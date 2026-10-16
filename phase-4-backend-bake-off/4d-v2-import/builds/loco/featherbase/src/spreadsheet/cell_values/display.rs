//! How a stored value is shown. Numbers, currency and percentages have
//! thousands separators; a date's order and a time's precision come from the
//! column (taken from the cells' format, V8); moments are shown in the
//! viewer's time zone.

use bigdecimal::{BigDecimal, RoundingMode, Zero};
use chrono_tz::Tz;

use super::{numbers::round15, ColumnSpec, ColumnType, Decimals, Value};
use crate::spreadsheet::formats::{Currency, DateOrder, TimePrecision};

#[must_use]
pub fn display(value: &Value, column: &ColumnSpec, viewer: Tz) -> String {
    match value {
        Value::Text(s) => s.clone(),
        Value::Choices(c) => c.join(", "),
        Value::Link(id) => format!("#{id}"),
        Value::Whole(i) => group(&i.to_string()),
        Value::YesNo(true) => "Yes".into(),
        Value::YesNo(false) => "No".into(),
        Value::Decimal(d) => match column.kind {
            ColumnType::Currency => {
                let currency = column.currency.unwrap_or(Currency::Rupee);
                let places = match column.decimals {
                    Decimals::Places(p) => p,
                    Decimals::General => currency.usual_decimals(),
                };
                let text = fixed(d, places);
                match text.strip_prefix('-') {
                    Some(abs) => format!("-{}{abs}", currency.symbol()),
                    None => format!("{}{text}", currency.symbol()),
                }
            }
            ColumnType::Percent => format!("{}%", number(d, column.decimals)),
            _ => number(d, column.decimals),
        },
        Value::Date(d) => date_text(*d, column.date_display),
        Value::Instant(t) => {
            let local = t.with_timezone(&viewer).naive_local();
            let date = date_text(local.date(), column.date_display);
            let time = match column.time_shown_to {
                TimePrecision::Minutes => local.format("%H:%M").to_string(),
                TimePrecision::Seconds => local.format("%H:%M:%S").to_string(),
                TimePrecision::Milliseconds => local.format("%H:%M:%S%.3f").to_string(),
            };
            format!("{date} {time}")
        }
    }
}

fn date_text(d: chrono::NaiveDate, order: DateOrder) -> String {
    match order {
        DateOrder::DayMonth => d.format("%d/%m/%Y").to_string(),
        DateOrder::MonthDay => d.format("%m/%d/%Y").to_string(),
        DateOrder::YearMonthDay => d.format("%Y-%m-%d").to_string(),
    }
}

/// A number with fixed or General decimals.
#[must_use]
pub fn number(d: &BigDecimal, decimals: Decimals) -> String {
    match decimals {
        Decimals::Places(p) => fixed(d, p),
        Decimals::General => general_number(d),
    }
}

/// Fixed decimals, rounded half away from zero, grouped.
#[must_use]
pub fn fixed(d: &BigDecimal, places: u32) -> String {
    let rounded = d.with_scale_round(i64::from(places), RoundingMode::HalfUp);
    let text = rounded.to_plain_string();
    group_number_text(&text)
}

/// Excel's General: up to 15 significant digits, scientific notation when
/// very small or very large.
#[must_use]
pub fn general_number(d: &BigDecimal) -> String {
    let d = d.normalized();
    if d.is_zero() {
        return "0".into();
    }
    let (digits, scale) = d.as_bigint_and_exponent();
    let negative = digits.sign() == num_bigint::Sign::Minus;
    let digit_text = digits.magnitude().to_string();
    let n = i64::try_from(digit_text.len()).unwrap_or(i64::MAX);
    let exponent = n - 1 - scale;
    if !(-9..15).contains(&exponent) {
        let mantissa = if digit_text.len() > 1 {
            format!("{}.{}", &digit_text[..1], &digit_text[1..])
        } else {
            digit_text.clone()
        };
        let sign = if exponent < 0 { '-' } else { '+' };
        return format!(
            "{}{mantissa}E{sign}{:02}",
            if negative { "-" } else { "" },
            exponent.abs()
        );
    }
    group_number_text(&d.to_plain_string())
}

/// General for a raw f64 (used when a format code can't be parsed).
#[must_use]
pub fn general_number_f64(f: f64) -> String {
    general_number(&round15(f))
}

fn group_number_text(text: &str) -> String {
    let (sign, rest) = text.strip_prefix('-').map_or(("", text), |r| ("-", r));
    let (int_part, frac) = rest
        .split_once('.')
        .map_or((rest, None), |(a, b)| (a, Some(b)));
    let grouped = group(int_part);
    match frac {
        Some(f) => format!("{sign}{grouped}.{f}"),
        None => format!("{sign}{grouped}"),
    }
}

/// Thousands separators in a run of digits (a leading "-" is kept).
#[must_use]
pub fn group(digits: &str) -> String {
    let (sign, digits) = digits.strip_prefix('-').map_or(("", digits), |r| ("-", r));
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    format!("{sign}{out}")
}
