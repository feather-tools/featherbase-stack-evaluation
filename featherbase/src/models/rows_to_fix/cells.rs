//! How a waiting row's cells are kept. Each cell keeps what the file held
//! (its value and format), so a re-check reads exactly what the import read;
//! only text a person types (or a fix writes) is read as typed text. Postgres
//! jsonb can't hold a NUL, so every stored string is escaped reversibly.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::spreadsheet::{cell_values::reasons::Problem, Cell, HeldCell};

fn escape(text: &str) -> String {
    text.replace('\\', "\\\\").replace('\0', "\\0")
}

fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('0') => out.push('\0'),
                Some(other) => out.push(other),
                None => out.push('\\'),
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// Applies a string function to every string in a JSON value.
fn map_strings(value: serde_json::Value, f: &dyn Fn(&str) -> String) -> serde_json::Value {
    use serde_json::Value as J;
    match value {
        J::String(s) => J::String(f(&s)),
        J::Array(a) => J::Array(a.into_iter().map(|v| map_strings(v, f)).collect()),
        J::Object(o) => J::Object(o.into_iter().map(|(k, v)| (k, map_strings(v, f))).collect()),
        other => other,
    }
}

/// Serialises for storage, escaping every string.
pub fn store<T: Serialize>(value: &T) -> serde_json::Value {
    map_strings(serde_json::to_value(value).unwrap_or_default(), &escape)
}

/// Reads stored JSON back, unescaping every string.
pub fn load<T: for<'de> Deserialize<'de> + Default>(value: &serde_json::Value) -> T {
    serde_json::from_value(map_strings(value.clone(), &unescape)).unwrap_or_default()
}

/// One cell of a waiting row.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Current {
    /// What the file held for this column (none when the cell was empty).
    #[serde(default)]
    pub held: Option<HeldCell>,
    /// Text a person typed, or a fix wrote; read as typed text.
    #[serde(default)]
    pub typed: Option<String>,
}

impl Current {
    /// The cell the reader reads: the typed text, else the held cell.
    #[must_use]
    pub fn cell(&self) -> Option<Cell> {
        match &self.typed {
            Some(t) if t.trim().is_empty() => None,
            Some(t) => Some(Cell::text(t.clone())),
            None => self.held.as_ref().map(Cell::from_held),
        }
    }

    /// The value as written: typed, else as the file holds it.
    #[must_use]
    pub fn text(&self) -> String {
        match &self.typed {
            Some(t) => t.clone(),
            None => self.original().unwrap_or_default(),
        }
    }

    /// The file's value, as written.
    #[must_use]
    pub fn original(&self) -> Option<String> {
        self.held.as_ref().map(|h| Cell::from_held(h).written())
    }

    /// The cell with this text typed into it.
    #[must_use]
    pub fn typed_as(&self, text: String) -> Self {
        Self {
            held: self.held.clone(),
            typed: Some(text),
        }
    }
}

/// The cells of a waiting row, by table column id.
pub type Cells = BTreeMap<i64, Current>;

/// The file's cells of a waiting row, by file column: the header and the
/// held cell (for the export of skipped columns).
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Original {
    pub header: String,
    #[serde(default)]
    pub held: Option<HeldCell>,
}

impl Original {
    #[must_use]
    pub fn text(&self) -> String {
        self.held
            .as_ref()
            .map(|h| Cell::from_held(h).written())
            .unwrap_or_default()
    }
}

/// One problem of a waiting row, with its column.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct StoredProblem {
    pub column_id: i64,
    pub problem: Problem,
}

/// "a; b", value problems first (as stored).
#[must_use]
pub fn reason_text(problems: &[StoredProblem]) -> String {
    problems
        .iter()
        .map(|p| p.problem.to_string())
        .collect::<Vec<_>>()
        .join("; ")
}

/// Cells keyed by column id as strings in JSON.
#[must_use]
pub fn store_cells(cells: &Cells) -> serde_json::Value {
    let by_string: BTreeMap<String, &Current> =
        cells.iter().map(|(k, v)| (k.to_string(), v)).collect();
    store(&by_string)
}

#[must_use]
pub fn load_cells(value: &serde_json::Value) -> Cells {
    load::<BTreeMap<String, Current>>(value)
        .into_iter()
        .filter_map(|(k, v)| Some((k.parse().ok()?, v)))
        .collect()
}

#[must_use]
pub fn load_originals(value: &serde_json::Value) -> BTreeMap<u32, Original> {
    load::<BTreeMap<String, Original>>(value)
        .into_iter()
        .filter_map(|(k, v)| Some((k.parse().ok()?, v)))
        .collect()
}
