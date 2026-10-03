use featherbase::models::spreadsheet_import::{header, plan};

use crate::support::{
    self,
    workbooks::{self, t},
};

/// Scenario: Header on row 1
#[test]
fn header_on_row_1() {
    let sheet = support::sheet(workbooks::table(
        &["Supplier name", "Code", "City"],
        vec![
            vec![t("Acme Traders"), t("SUP-001"), t("Chennai")],
            vec![t("Bharat Metals"), t("SUP-002"), t("Mumbai")],
        ],
    ));
    let header_row = header::find(&sheet);
    assert_eq!(header_row, Some(1));
    assert_eq!(
        header::names(&sheet, header_row),
        vec!["Supplier name", "Code", "City"]
    );
    let data: Vec<u32> = plan::data_rows(&sheet, header_row)
        .iter()
        .map(|r| r.number)
        .collect();
    assert_eq!(data, vec![2, 3]);
}
