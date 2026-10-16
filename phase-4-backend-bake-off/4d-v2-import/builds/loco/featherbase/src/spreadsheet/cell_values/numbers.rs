//! Whole number, Number and Currency: the number the cell holds (rounded as
//! Excel rounds, to 15 significant digits), or the number a text cell spells.
//! A currency cell or "Rs 1,200" carries its currency; a different currency
//! from the column's doesn't fit.

use std::str::FromStr;

use bigdecimal::{BigDecimal, ToPrimitive};

use super::{ColumnSpec, ColumnType, Decimals, Reading, Reason, Value};
use crate::spreadsheet::{
    formats::{Currency, FormatKind},
    workbook::{Cell, Held},
};

/// The held f64 rounded to 15 significant digits, as Excel keeps it.
#[must_use]
pub fn round15(f: f64) -> BigDecimal {
    if f == 0.0 || !f.is_finite() {
        return BigDecimal::from(0);
    }
    BigDecimal::from_str(&format!("{f:.14e}"))
        .map(|d| d.normalized())
        .unwrap_or_default()
}

/// Digits after the decimal point, never negative.
#[must_use]
pub fn decimals_of(d: &BigDecimal) -> u32 {
    let n = d.normalized().fractional_digit_count();
    u32::try_from(n.max(0)).unwrap_or(u32::MAX)
}

const MARKERS: &[&str] = &[
    "₹", "Rs.", "Rs", "rs.", "rs", "RS", "INR", "$", "US$", "USD", "€", "EUR", "£", "GBP", "¥",
    "￥", "JPY",
];

/// A number written as text, with the currency marker it carried, if any.
#[must_use]
pub fn parse_text(s: &str) -> Option<(BigDecimal, Option<Currency>)> {
    let mut rest = s.trim();
    let mut negative = false;
    if let Some(r) = rest.strip_prefix('-') {
        negative = true;
        rest = r.trim_start();
    }
    let mut currency = None;
    for m in MARKERS {
        if let Some(r) = rest.strip_prefix(m) {
            currency = Currency::from_marker(m);
            rest = r.trim_start();
            break;
        }
    }
    if currency.is_none() {
        for m in MARKERS {
            if let Some(r) = rest.strip_suffix(m) {
                currency = Currency::from_marker(m);
                rest = r.trim_end();
                break;
            }
        }
    }
    if let Some(r) = rest.strip_prefix('-') {
        if negative {
            return None;
        }
        negative = true;
        rest = r.trim_start();
    }
    let rest = rest.strip_prefix('+').unwrap_or(rest);
    if rest.is_empty() {
        return None;
    }
    // Thousands separators: commas between digit groups.
    let digits: String = rest.chars().filter(|c| *c != ',').collect();
    let valid = digits
        .chars()
        .all(|c| c.is_ascii_digit() || matches!(c, '.' | 'e' | 'E' | '+' | '-'))
        && digits
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_digit() || c == '.')
        && digits.chars().any(|c| c.is_ascii_digit());
    if !valid {
        return None;
    }
    let mut value = BigDecimal::from_str(&digits).ok()?.normalized();
    if negative {
        value = -value;
    }
    Some((value, currency))
}

/// The number in a cell, and the currency its format or text carries.
#[must_use]
pub fn number_in(cell: &Cell) -> Option<(BigDecimal, Option<Currency>)> {
    match &cell.held {
        Held::Number(n) => {
            let currency = match &cell.format.kind {
                FormatKind::Currency { currency, .. } => Some(*currency),
                _ => None,
            };
            Some((round15(*n), currency))
        }
        Held::Text(s) => parse_text(s),
        _ => None,
    }
}

#[must_use]
pub fn read(cell: &Cell, column: &ColumnSpec) -> Reading {
    let not_a_number = match column.kind {
        ColumnType::WholeNumber => Reason::NotWholeNumber,
        _ => Reason::NotNumber,
    };
    let Some((value, cell_currency)) = number_in(cell) else {
        return Reading::DoesNotFit(not_a_number);
    };
    match column.kind {
        ColumnType::WholeNumber => {
            if !value.is_integer() {
                return Reading::DoesNotFit(Reason::HasDecimals);
            }
            value
                .to_i64()
                .map_or(Reading::DoesNotFit(Reason::NotWholeNumber), |i| {
                    Reading::fits(Value::Whole(i))
                })
        }
        ColumnType::Currency => {
            let expected = column.currency.unwrap_or(Currency::Rupee);
            if let Some(found) = cell_currency {
                if found != expected {
                    return Reading::DoesNotFit(Reason::OtherCurrency { found, expected });
                }
            }
            let allowed = match column.decimals {
                Decimals::Places(p) => p,
                Decimals::General => expected.usual_decimals(),
            };
            if decimals_of(&value) > allowed {
                return Reading::DoesNotFit(Reason::TooManyDecimals { currency: expected });
            }
            Reading::fits(Value::Decimal(value))
        }
        _ => Reading::fits(Value::Decimal(value)),
    }
}

/// Suggesting Whole number: a number cell or number text with no decimals,
/// never digits with a leading zero.
#[must_use]
pub fn looks_whole(cell: &Cell) -> bool {
    !has_leading_zero(cell) && number_in(cell).is_some_and(|(v, _)| v.is_integer())
}

/// Suggesting Number: any number, never digits with a leading zero.
#[must_use]
pub fn looks_number(cell: &Cell) -> bool {
    !has_leading_zero(cell) && number_in(cell).is_some()
}

/// Suggesting Currency: an Excel currency cell.
#[must_use]
pub fn looks_currency(cell: &Cell) -> bool {
    matches!(cell.held, Held::Number(_)) && matches!(cell.format.kind, FormatKind::Currency { .. })
}

/// "00042": only digits, starting with 0 and longer than one digit.
#[must_use]
pub fn has_leading_zero(cell: &Cell) -> bool {
    match &cell.held {
        Held::Text(s) => {
            let t = s.trim();
            t.len() > 1 && t.starts_with('0') && t.chars().all(|c| c.is_ascii_digit())
        }
        Held::Number(_) => {
            let shown = cell.shown();
            shown.len() > 1 && shown.starts_with('0') && shown.chars().all(|c| c.is_ascii_digit())
        }
        _ => false,
    }
}
