//! The table's own rules, in one place: required, and key or unique values
//! compared ignoring letter case and all spaces, within the rows given (“is
//! also in row <n>”) and against the table (“already exists”). The import's
//! planner, `records::save` and Rows to fix all check through [`check`];
//! only where the "already in the table" answers come from differs (none for
//! a new table, the database otherwise: `records::existing`).

use std::collections::HashMap;

use crate::spreadsheet::cell_values::{keys::normalise_key, reasons::Problem, Reason, Value};

/// A cell after reading: blank, a value, or a value that didn't fit (whose
/// problem is already reported, so it isn't also "blank").
#[derive(Clone, Debug, PartialEq)]
pub enum Checked {
    Blank,
    Value(Value),
    Misfit,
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
    let mut first_seen: Vec<HashMap<String, u32>> = columns.iter().map(|_| HashMap::new()).collect();
    rows.iter()
        .map(|row| {
            let mut problems = Vec::new();
            for (i, column) in columns.iter().enumerate() {
                let cell = row.cells.get(i).unwrap_or(&Checked::Blank);
                let written = row.written.get(i).cloned().flatten();
                match cell {
                    Checked::Blank if column.required => problems.push(Problem {
                        column: column.name.clone(),
                        value: None,
                        reason: Reason::Blank,
                    }),
                    Checked::Value(v) if column.unique => {
                        let k = key_of(v);
                        if let Some(first) = first_seen[i].get(&k) {
                            problems.push(Problem {
                                column: column.name.clone(),
                                value: written,
                                reason: Reason::AlsoInRow { row: *first },
                            });
                        } else {
                            first_seen[i].insert(k.clone(), row.number);
                            if existing.exists(i, &k) {
                                problems.push(Problem {
                                    column: column.name.clone(),
                                    value: written,
                                    reason: Reason::AlreadyExists,
                                });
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
