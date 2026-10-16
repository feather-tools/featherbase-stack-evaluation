//! Yes/No: an Excel TRUE/FALSE cell, or Yes/Y/1/true and No/N/0/false in any
//! letter case.

use super::{Reading, Reason, Value};
use crate::spreadsheet::workbook::{Cell, Held};

fn word(s: &str) -> Option<bool> {
    match s.trim().to_lowercase().as_str() {
        "yes" | "y" | "1" | "true" => Some(true),
        "no" | "n" | "0" | "false" => Some(false),
        _ => None,
    }
}

fn as_yes_no(cell: &Cell) -> Option<bool> {
    match &cell.held {
        Held::Bool(b) => Some(*b),
        Held::Number(n) if *n == 1.0 => Some(true),
        Held::Number(n) if *n == 0.0 => Some(false),
        Held::Text(s) => word(s),
        _ => None,
    }
}

#[must_use]
pub fn read(cell: &Cell) -> Reading {
    as_yes_no(cell).map_or(Reading::DoesNotFit(Reason::NotYesNo), |b| {
        Reading::fits(Value::YesNo(b))
    })
}

/// Suggesting Yes/No: the same values reading accepts.
#[must_use]
pub fn looks_like(cell: &Cell) -> bool {
    as_yes_no(cell).is_some()
}
