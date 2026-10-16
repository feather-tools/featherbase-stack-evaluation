//! tables/reading-cell-values: one module per requirement, one test per
//! scenario, named after it. Value tables are table-driven.

mod choices;
mod dates_and_times;
mod dates_written_as_text;
mod email_url_and_phone;
mod formulas;
mod links;
mod links_through_import;
mod numbers_and_currency;
mod percent;
mod reasons_a_value_doesnt_fit;
mod text;
mod yes_no;

use featherbase::spreadsheet::{
    cell_values::{self, defaults, ColumnSpec, ColumnType, Reading, ReadingChoices, Value},
    Cell,
};

/// A column of `kind` set up from its cells, as a new column is.
pub fn column_for(kind: ColumnType, cells: &[&Cell]) -> ColumnSpec {
    let d = defaults::infer(cells.iter().copied(), kind, "IN");
    ColumnSpec {
        kind,
        decimals: d.decimals.value,
        currency: Some(d.currency.value),
        date_display: d.date_display,
        time_shown_to: d.time_shown_to.value,
        options: Vec::new(),
        link_to: None,
    }
}

pub fn india() -> ReadingChoices {
    ReadingChoices {
        time_zone: chrono_tz::Asia::Kolkata,
        ..ReadingChoices::default()
    }
}

/// Reads a cell into a column; returns the stored value and how it shows,
/// or `None` when it doesn't fit.
pub fn stored_and_shown(cell: &Cell, column: &ColumnSpec) -> Option<(Value, String)> {
    match cell_values::read(Some(cell), column, &india(), &cell_values::NoLinks) {
        Reading::Fits { value, .. } => {
            let shown = cell_values::display(&value, column, chrono_tz::Asia::Kolkata);
            Some((value, shown))
        }
        Reading::DoesNotFit(_) => None,
        Reading::Blank => panic!("a blank cell"),
    }
}
