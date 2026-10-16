use featherbase::spreadsheet::cell_values::{
    self, ColumnSpec, ColumnType, Reading, ReadingChoices, Reason, Value,
};

use crate::support::{
    self,
    workbooks::{self, C},
};

/// Scenario: Each formula case
#[test]
fn each_formula_case() {
    let bytes = workbooks::one_sheet(vec![
        vec![C::Formula("=B2*2", "240")],
        vec![C::Formula("=B3*2", "")],
        vec![C::Formula("=NA()", "#N/A")],
    ]);
    // A formula saved without a value: its <v> is removed from the file.
    let bytes = workbooks::without_formula_values(&bytes, &["A2"]);
    let sheet = support::sheet(bytes);
    let whole = ColumnSpec::of(ColumnType::WholeNumber);
    let read =
        |row: usize| cell_values::read(sheet.rows[row].cell(0), &whole, &ReadingChoices::default(), &cell_values::NoLinks);
    assert_eq!(
        read(0),
        Reading::Fits {
            value: Value::Whole(240),
            tidy: None
        }
    );
    assert_eq!(read(1), Reading::DoesNotFit(Reason::NoSavedValue));
    assert_eq!(read(2), Reading::DoesNotFit(Reason::ExcelError));
}
