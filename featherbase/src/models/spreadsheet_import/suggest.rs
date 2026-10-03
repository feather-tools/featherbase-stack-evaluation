//! How a type is suggested: the first type in the spec's ordered list that at
//! least 90% of a column's non-blank values fit. Each type's own file says
//! what "looks like" it; this file only orders them and applies the rules
//! that span types (mostly numbers, choices, long text, no saved values).

use std::collections::HashSet;

use crate::spreadsheet::{
    cell_values::{choices, contact, dates, numbers, percent, text, yes_no, ColumnType},
    workbook::{Cell, Held},
};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Suggestion {
    pub kind: ColumnType,
    pub reason: String,
}

fn suggestion(kind: ColumnType, reason: &str) -> Suggestion {
    Suggestion {
        kind,
        reason: reason.to_string(),
    }
}

type LooksLike = fn(&Cell) -> bool;

/// The ordered list, orders 1 to 10 (choices and Text follow).
const ORDER: &[(ColumnType, LooksLike, &str)] = &[
    (
        ColumnType::YesNo,
        yes_no::looks_like,
        "Only yes and no values",
    ),
    (ColumnType::Percent, percent::looks_like, "Percent cells"),
    (
        ColumnType::Currency,
        numbers::looks_currency,
        "Currency cells",
    ),
    (
        ColumnType::Phone,
        contact::looks_like_phone,
        "Phone numbers",
    ),
    (
        ColumnType::WholeNumber,
        numbers::looks_whole,
        "Whole numbers",
    ),
    (ColumnType::Number, numbers::looks_number, "Numbers"),
    (
        ColumnType::DateTime,
        dates::looks_like_date_time,
        "Dates with times",
    ),
    (ColumnType::Date, dates::looks_like_date, "Dates"),
    (
        ColumnType::Email,
        contact::looks_like_email,
        "Email addresses",
    ),
    (ColumnType::Url, contact::looks_like_url, "Web addresses"),
];

/// Distinct values (ignoring letter case) for a choice column, and whether
/// any cell holds two or more comma-separated parts.
fn distinct(values: &[&Cell], kind: ColumnType) -> (usize, bool) {
    let mut seen = HashSet::new();
    let mut several = false;
    for cell in values {
        let parts = choices::parts(cell, kind);
        several |= parts.len() >= 2;
        for p in parts {
            seen.insert(p.to_lowercase());
        }
    }
    (seen.len(), several)
}

/// Suggests a type for a new table's column from its non-blank cells.
#[must_use]
pub fn suggest(cells: &[&Cell]) -> Suggestion {
    let values: Vec<&Cell> = cells
        .iter()
        .copied()
        .filter(|c| !matches!(c.held, Held::FormulaWithoutValue | Held::Error(_)))
        .collect();
    if values.is_empty() {
        return if cells.is_empty() {
            suggestion(ColumnType::Text, "Text")
        } else {
            suggestion(ColumnType::Text, "No saved values")
        };
    }
    let n = values.len();
    let reaches = |count: usize| count * 10 >= n * 9;

    for (kind, looks_like, reason) in ORDER {
        if reaches(values.iter().filter(|c| looks_like(c)).count()) {
            return suggestion(*kind, reason);
        }
    }
    let numbers = values.iter().filter(|c| numbers::looks_number(c)).count();
    if numbers * 2 > n {
        let whole = values.iter().filter(|c| numbers::looks_whole(c)).count();
        return if whole * 10 >= numbers * 9 {
            suggestion(ColumnType::WholeNumber, "Mostly whole numbers")
        } else {
            suggestion(ColumnType::Number, "Mostly numbers")
        };
    }
    if values.iter().any(|c| text::needs_long_text(c)) {
        return suggestion(ColumnType::LongText, "Long or multi-line values");
    }
    let (parts, several) = distinct(&values, ColumnType::MultipleChoice);
    if several && parts * 4 < n {
        return Suggestion {
            kind: ColumnType::MultipleChoice,
            reason: format!("{parts} different values"),
        };
    }
    let (single, _) = distinct(&values, ColumnType::SingleChoice);
    if single * 4 < n {
        return Suggestion {
            kind: ColumnType::SingleChoice,
            reason: format!("{single} different values"),
        };
    }
    suggestion(ColumnType::Text, "Text")
}
