//! The settings a new column takes from its cells: decimal places, currency,
//! date order and time precision, each the one most of its cells show.
//! An existing column keeps its own; the review shows each and lets me change it.

use std::collections::HashMap;
use std::hash::Hash;

use super::{ColumnType, Decimals};
use crate::spreadsheet::{
    formats::{Currency, DateOrder, FormatKind, TimePrecision},
    workbook::{Cell, Held},
};

/// One setting, and whether it is what most cells show (for the note).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FromCells<T> {
    pub value: T,
    pub as_most_cells_show: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ColumnDefaults {
    pub decimals: FromCells<Decimals>,
    pub currency: FromCells<Currency>,
    pub date_display: DateOrder,
    pub time_shown_to: FromCells<TimePrecision>,
}

fn most_common<T: Eq + Hash + Copy>(items: impl Iterator<Item = T>) -> Option<T> {
    let mut counts: HashMap<T, (usize, usize)> = HashMap::new();
    for (i, item) in items.enumerate() {
        let e = counts.entry(item).or_insert((0, i));
        e.0 += 1;
    }
    counts
        .into_iter()
        .max_by(|a, b| a.1 .0.cmp(&b.1 .0).then(b.1 .1.cmp(&a.1 .1)))
        .map(|(k, _)| k)
}

/// Works out a new column's settings from its cells, for the given type.
#[must_use]
pub fn infer<'a>(
    cells: impl Iterator<Item = &'a Cell> + Clone,
    kind: ColumnType,
    country: &str,
) -> ColumnDefaults {
    let numeric = cells.clone().filter(|c| matches!(c.held, Held::Number(_)));
    let decimals = most_common(numeric.clone().map(|c| match c.format.kind {
        FormatKind::Number { decimals, .. }
        | FormatKind::Percent { decimals }
        | FormatKind::Currency { decimals, .. } => Decimals::Places(decimals),
        _ => Decimals::General,
    }));
    let currency = most_common(numeric.clone().filter_map(|c| match c.format.kind {
        FormatKind::Currency { currency, .. } => Some(currency),
        _ => None,
    }));
    let currency_decimals = most_common(numeric.filter_map(|c| match c.format.kind {
        FormatKind::Currency { decimals, .. } => Some(Decimals::Places(decimals)),
        _ => None,
    }));
    let dates = cells.filter_map(|c| match c.format.kind {
        FormatKind::Date { order, time } => Some((order, time)),
        _ => None,
    });
    let date_display = most_common(dates.clone().map(|(o, _)| o)).unwrap_or(DateOrder::DayMonth);
    let time = most_common(dates.filter_map(|(_, t)| t));

    let decimals = match kind {
        ColumnType::Currency => {
            let fallback = Currency::for_country(country);
            match currency_decimals {
                Some(d) => FromCells {
                    value: d,
                    as_most_cells_show: true,
                },
                None => FromCells {
                    value: Decimals::Places(currency.unwrap_or(fallback).usual_decimals()),
                    as_most_cells_show: false,
                },
            }
        }
        _ => match decimals {
            Some(d) => FromCells {
                value: d,
                as_most_cells_show: true,
            },
            None => FromCells {
                value: Decimals::General,
                as_most_cells_show: false,
            },
        },
    };
    ColumnDefaults {
        decimals,
        currency: match currency {
            Some(c) => FromCells {
                value: c,
                as_most_cells_show: true,
            },
            None => FromCells {
                value: Currency::for_country(country),
                as_most_cells_show: false,
            },
        },
        date_display,
        time_shown_to: match time {
            Some(t) => FromCells {
                value: t,
                as_most_cells_show: true,
            },
            None => FromCells {
                value: TimePrecision::Minutes,
                as_most_cells_show: false,
            },
        },
    }
}
