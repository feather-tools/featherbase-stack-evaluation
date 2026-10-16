//! Single and Multiple choice: a value matches an option ignoring letter
//! case and is stored with the option's spelling; a Multiple choice cell
//! lists options separated by commas. For a new table the options come from
//! the file, spellings that differ only in case merged into the most common.

use std::collections::HashMap;

use super::{ColumnSpec, ColumnType, Reading, Reason, Value};
use crate::spreadsheet::workbook::Cell;

fn find<'a>(options: &'a [String], value: &str) -> Option<&'a String> {
    let v = value.trim();
    // The exact spelling first (spellings kept apart are different options),
    // then ignoring letter case.
    options.iter().find(|o| o.as_str() == v).or_else(|| {
        options
            .iter()
            .find(|o| o.to_lowercase() == v.to_lowercase())
    })
}

/// The parts of a cell, split on commas for Multiple choice.
#[must_use]
pub fn parts(cell: &Cell, kind: ColumnType) -> Vec<String> {
    // An Excel error or a formula with no saved value is no option.
    if matches!(cell.held, crate::spreadsheet::Held::Error(_) | crate::spreadsheet::Held::FormulaWithoutValue) {
        return Vec::new();
    }
    let shown = cell.shown();
    if kind == ColumnType::MultipleChoice {
        shown
            .split(',')
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .collect()
    } else {
        vec![shown.trim().to_string()]
    }
}

#[must_use]
pub fn read(cell: &Cell, column: &ColumnSpec) -> Reading {
    let parts = parts(cell, column.kind);
    if parts.is_empty() || parts.iter().all(String::is_empty) {
        return Reading::Blank;
    }
    let mut matched = Vec::new();
    for p in &parts {
        match find(&column.options, p) {
            Some(o) if !matched.contains(o) => matched.push(o.clone()),
            Some(_) => {}
            None => return Reading::DoesNotFit(Reason::NotOption),
        }
    }
    if column.kind == ColumnType::MultipleChoice {
        Reading::fits(Value::Choices(matched))
    } else {
        Reading::fits(Value::Text(matched.remove(0)))
    }
}

/// The options a new column gets from its cells, and the spellings merged:
/// `(merged spellings, kept spelling)`. With `keep_apart`, every spelling is
/// its own option.
#[must_use]
pub fn options_from<'a>(
    cells: impl Iterator<Item = &'a Cell>,
    kind: ColumnType,
    keep_apart: bool,
) -> (Vec<String>, Vec<(Vec<String>, String)>) {
    // Per lower-case key: each spelling's count, in first-seen order.
    let mut groups: Vec<(String, Vec<(String, usize)>)> = Vec::new();
    let mut index: HashMap<String, usize> = HashMap::new();
    for cell in cells {
        for part in parts(cell, kind) {
            if part.is_empty() {
                continue;
            }
            let key = if keep_apart {
                part.clone()
            } else {
                part.to_lowercase()
            };
            let g = *index.entry(key.clone()).or_insert_with(|| {
                groups.push((key, Vec::new()));
                groups.len() - 1
            });
            match groups[g].1.iter_mut().find(|(s, _)| *s == part) {
                Some((_, n)) => *n += 1,
                None => groups[g].1.push((part, 1)),
            }
        }
    }
    let mut options = Vec::new();
    let mut merged = Vec::new();
    for (_, spellings) in groups {
        let best = spellings
            .iter()
            .enumerate()
            .max_by(|(ia, a), (ib, b)| a.1.cmp(&b.1).then(ib.cmp(ia)))
            .map(|(_, (s, _))| s.clone())
            .unwrap_or_default();
        if spellings.len() > 1 {
            merged.push((
                spellings.iter().map(|(s, _)| s.clone()).collect(),
                best.clone(),
            ));
        }
        options.push(best);
    }
    (options, merged)
}
