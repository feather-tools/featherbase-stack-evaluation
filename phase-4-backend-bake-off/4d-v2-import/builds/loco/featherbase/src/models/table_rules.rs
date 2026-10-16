//! The table's own rules, in one place: required, and key or unique values
//! compared ignoring letter case and all spaces, within the rows given (“is
//! also in row <n>”) and against the table (“already exists”). The import's
//! planner, `records::save` and Rows to fix all check through [`check`];
//! only where the "already in the table" answers come from differs (none for
//! a new table, the database otherwise: `records::existing`).

use std::collections::HashMap;

use crate::spreadsheet::cell_values::{keys::normalise_key, reasons::Problem, Reason, Value};

/// A cell after reading: blank, a value, or a value that didn't fit (whose
/// problem is already reported, so it isn't also "blank"), or, in a row
/// that updates a record, a cell that keeps the record's value (not checked
/// again).
#[derive(Clone, Debug, PartialEq)]
pub enum Checked {
    Blank,
    Value(Value),
    Misfit,
    Kept,
}

impl Checked {
    #[must_use]
    pub fn value(&self) -> Option<&Value> {
        match self {
            Self::Value(v) => Some(v),
            _ => None,
        }
    }
}

/// What the rules need to know about one column.
#[derive(Clone, Debug)]
pub struct RuleColumn {
    pub name: String,
    pub required: bool,
    pub unique: bool,
}

/// One row to check.
pub struct RuleRow<'a> {
    /// The spreadsheet row number (for "is also in row <n>").
    pub number: u32,
    pub cells: &'a [Checked],
    /// Each cell as written, for messages.
    pub written: &'a [Option<String>],
}

/// Values already in the table, by column index.
pub trait ExistingValues {
    fn exists(&self, column: usize, key: &str) -> bool;
}

/// A new table holds nothing yet.
pub struct NoExistingValues;

impl ExistingValues for NoExistingValues {
    fn exists(&self, _: usize, _: &str) -> bool {
        false
    }
}

/// The comparable form of a key or unique value.
#[must_use]
pub fn key_of(value: &Value) -> String {
    match value {
        Value::Text(s) => normalise_key(s),
        Value::Decimal(d) => d.normalized().to_string(),
        Value::Whole(i) | Value::Link(i) => i.to_string(),
        Value::YesNo(b) => b.to_string(),
        Value::Date(d) => d.to_string(),
        Value::Instant(t) => t.timestamp_millis().to_string(),
        Value::Choices(c) => normalise_key(&c.join(",")),
    }
}

/// The table-rule problems of each row, in column order.
#[must_use]
pub fn check(
    columns: &[RuleColumn],
    rows: &[RuleRow<'_>],
    existing: &dyn ExistingValues,
) -> Vec<Vec<Problem>> {
    check_indexed(columns, rows, existing)
        .into_iter()
        .map(|ps| ps.into_iter().map(|(_, p)| p).collect())
        .collect()
}

/// As [`check`], each problem with its column's index.
fn check_indexed(
    columns: &[RuleColumn],
    rows: &[RuleRow<'_>],
    existing: &dyn ExistingValues,
) -> Vec<Vec<(usize, Problem)>> {
    let mut first_seen: Vec<HashMap<String, u32>> = columns.iter().map(|_| HashMap::new()).collect();
    rows.iter()
        .map(|row| {
            let mut problems = Vec::new();
            for (i, column) in columns.iter().enumerate() {
                let cell = row.cells.get(i).unwrap_or(&Checked::Blank);
                let written = row.written.get(i).cloned().flatten();
                match cell {
                    Checked::Blank if column.required => problems.push((
                        i,
                        Problem {
                            column: column.name.clone(),
                            value: None,
                            reason: Reason::Blank,
                        },
                    )),
                    Checked::Value(v) if column.unique => {
                        let k = key_of(v);
                        if let Some(first) = first_seen[i].get(&k) {
                            problems.push((
                                i,
                                Problem {
                                    column: column.name.clone(),
                                    value: written,
                                    reason: Reason::AlsoInRow { row: *first },
                                },
                            ));
                        } else {
                            first_seen[i].insert(k.clone(), row.number);
                            if existing.exists(i, &k) {
                                problems.push((
                                    i,
                                    Problem {
                                        column: column.name.clone(),
                                        value: written,
                                        reason: Reason::AlreadyExists,
                                    },
                                ));
                            }
                        }
                    }
                    _ => {}
                }
            }
            problems
        })
        .collect()
}

/// Whether a value from the file equals a stored one (numbers by value,
/// a link by the record it points at).
#[must_use]
pub fn same(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Whole(x) | Value::Link(x), Value::Whole(y) | Value::Link(y)) => x == y,
        (Value::Decimal(x), Value::Decimal(y)) => x == y,
        (Value::Decimal(x), Value::Whole(y)) | (Value::Whole(y), Value::Decimal(x)) => {
            x.is_integer() && bigdecimal::ToPrimitive::to_i64(x) == Some(*y)
        }
        _ => a == b,
    }
}

/// How rows go into a table.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Add,
    Update,
    UpdateOrAdd,
}

impl Mode {
    #[must_use]
    pub fn from_name(s: &str) -> Option<Self> {
        match s {
            "add" => Some(Self::Add),
            "update" => Some(Self::Update),
            "update_or_add" => Some(Self::UpdateOrAdd),
            _ => None,
        }
    }

    #[must_use]
    pub fn name(self) -> &'static str {
        match self {
            Self::Add => "add",
            Self::Update => "update",
            Self::UpdateOrAdd => "update_or_add",
        }
    }

    #[must_use]
    pub fn label(self) -> &'static str {
        match self {
            Self::Add => "Add every row",
            Self::Update => "Update matching rows",
            Self::UpdateOrAdd => "Update matching rows and add the rest",
        }
    }
}

/// A stored record a row can match: its id, version and values (aligned
/// with the rule columns).
pub struct Matched<'a> {
    pub id: i64,
    pub version: i32,
    pub values: &'a [Option<Value>],
}

/// The table's records by the comparable form of the match column.
pub trait Records {
    fn find(&self, key: &str) -> Option<Matched<'_>>;
}

/// Rows matching records on one column.
pub struct Matching<'a> {
    pub mode: Mode,
    /// Index of the match column among the rule columns.
    pub column: usize,
    pub table: String,
    pub records: &'a dyn Records,
}

/// What a row will do.
#[derive(Clone, Debug, PartialEq)]
pub enum Outcome {
    Add,
    /// The record to update and the columns whose values change.
    Update { id: i64, version: i32, changes: Vec<usize> },
    Unchanged { id: i64 },
}

/// A row decided: what it will do once it fits, and its table-rule problems
/// (in column order). A row with problems waits, remembering its action.
#[derive(Clone, Debug)]
pub struct Decided {
    pub outcome: Outcome,
    pub problems: Vec<Problem>,
    /// For a row that waits: "add" or "update", and the record it matched.
    pub action: &'static str,
    pub matched: Option<i64>,
}

/// Decides every row: matches it on the match column when updating (an
/// update never rewrites the match column and a blank cell keeps the
/// stored value), then checks the table's rules on what would be written.
#[must_use]
pub fn decide(
    columns: &[RuleColumn],
    rows: &[RuleRow<'_>],
    existing: &dyn ExistingValues,
    matching: Option<&Matching<'_>>,
) -> Vec<Decided> {
    let Some(m) = matching.filter(|m| m.mode != Mode::Add) else {
        return check(columns, rows, existing)
            .into_iter()
            .map(|problems| Decided {
                outcome: Outcome::Add,
                problems,
                action: "add",
                matched: None,
            })
            .collect();
    };
    let mut first_seen: HashMap<String, u32> = HashMap::new();
    let mut outcomes = Vec::with_capacity(rows.len());
    let mut match_problems: Vec<Option<Problem>> = Vec::with_capacity(rows.len());
    let mut rule_cells: Vec<Vec<Checked>> = Vec::with_capacity(rows.len());
    let no_match = |m: &Matching<'_>| if m.mode == Mode::Update { "update" } else { "add" };
    for row in rows {
        let written = row.written.get(m.column).cloned().flatten();
        let problem = |reason| Problem {
            column: columns[m.column].name.clone(),
            value: written.clone(),
            reason,
        };
        let mut cells: Vec<Checked> = row.cells.to_vec();
        let (outcome, action, matched, mp) = match row.cells.get(m.column).unwrap_or(&Checked::Blank) {
            Checked::Blank | Checked::Kept => (
                Outcome::Add,
                no_match(m),
                None,
                Some(Problem { column: columns[m.column].name.clone(), value: None, reason: Reason::Blank }),
            ),
            Checked::Misfit => (Outcome::Add, no_match(m), None, None),
            Checked::Value(v) => {
                let k = key_of(v);
                if let Some(first) = first_seen.get(&k) {
                    (Outcome::Add, no_match(m), None, Some(problem(Reason::AlsoInRow { row: *first })))
                } else {
                    first_seen.insert(k.clone(), row.number);
                    match m.records.find(&k) {
                        Some(record) => {
                            let mut changes = Vec::new();
                            for (j, cell) in cells.iter_mut().enumerate() {
                                if j == m.column {
                                    *cell = Checked::Kept;
                                    continue;
                                }
                                let stored = record.values.get(j).cloned().flatten();
                                match cell {
                                    Checked::Blank => {
                                        if !(columns[j].required && stored.is_none()) {
                                            *cell = Checked::Kept;
                                        }
                                    }
                                    Checked::Value(v) => {
                                        if stored.as_ref().is_some_and(|s| same(v, s)) {
                                            *cell = Checked::Kept;
                                        } else {
                                            changes.push(j);
                                        }
                                    }
                                    Checked::Misfit | Checked::Kept => {}
                                }
                            }
                            let outcome = if changes.is_empty() {
                                Outcome::Unchanged { id: record.id }
                            } else {
                                Outcome::Update { id: record.id, version: record.version, changes }
                            };
                            (outcome, "update", Some(record.id), None)
                        }
                        None if m.mode == Mode::Update => (
                            Outcome::Add,
                            "update",
                            None,
                            Some(problem(Reason::KeyNoMatch { table: m.table.clone() })),
                        ),
                        None => (Outcome::Add, "add", None, None),
                    }
                }
            }
        };
        // The match column was checked here, not by the rules below.
        if let Some(c) = cells.get_mut(m.column) {
            if !matches!(c, Checked::Misfit) {
                *c = Checked::Kept;
            }
        }
        outcomes.push((outcome, action, matched));
        match_problems.push(mp);
        rule_cells.push(cells);
    }
    let rule_rows: Vec<RuleRow<'_>> = rows
        .iter()
        .zip(&rule_cells)
        .map(|(r, cells)| RuleRow { number: r.number, cells, written: r.written })
        .collect();
    check_indexed(columns, &rule_rows, existing)
        .into_iter()
        .zip(match_problems)
        .zip(outcomes)
        .map(|((mut problems, mp), (outcome, action, matched))| {
            if let Some(p) = mp {
                let at = problems.iter().position(|(i, _)| *i > m.column).unwrap_or(problems.len());
                problems.insert(at, (m.column, p));
            }
            Decided {
                outcome,
                problems: problems.into_iter().map(|(_, p)| p).collect(),
                action,
                matched,
            }
        })
        .collect()
}
