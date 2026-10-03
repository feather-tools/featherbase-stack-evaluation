use featherbase::{
    models::spreadsheet_import::suggest::suggest, spreadsheet::cell_values::ColumnType,
};

use crate::support::{
    self,
    workbooks::{self, serial, t, C},
};

fn suggested(cells: Vec<C>) -> (ColumnType, String) {
    let sheet = support::sheet(workbooks::one_sheet(
        cells.into_iter().map(|c| vec![c]).collect(),
    ));
    let cells: Vec<_> = sheet.rows.iter().filter_map(|r| r.cell(0)).collect();
    let s = suggest(&cells);
    (s.kind, s.reason)
}

/// Scenario: Each suggested type (Yes/No, Whole number, Number, Date & time,
/// Date and Text; the other rows arrive with their types in slice 2)
#[test]
fn each_suggested_type() {
    let expect = |cells: Vec<C>, kind: ColumnType, reason: &str| {
        assert_eq!(suggested(cells), (kind, reason.to_string()));
    };
    expect(
        vec![t("Yes"), t("No"), t("Yes")],
        ColumnType::YesNo,
        "Only yes and no values",
    );
    expect(
        vec![C::Num(4.0), C::Num(5.0), C::Num(3.0)],
        ColumnType::WholeNumber,
        "Whole numbers",
    );
    expect(
        vec![C::Num(2.5), C::Num(3.75)],
        ColumnType::Number,
        "Numbers",
    );
    expect(
        vec![C::NumF(serial(2026, 3, 1, 9, 15, 0.0), "dd/mm/yyyy hh:mm")],
        ColumnType::DateTime,
        "Dates with times",
    );
    expect(
        vec![C::NumF(serial(2024, 6, 14, 0, 0, 0.0), "dd/mm/yyyy")],
        ColumnType::Date,
        "Dates",
    );
    expect(vec![t("Acme Traders")], ColumnType::Text, "Text");
}
