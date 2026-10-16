use featherbase::spreadsheet::{
    cell_values::{ColumnSpec, ColumnType, Value},
    Cell,
};

use super::stored_and_shown;
use crate::support::{
    self,
    workbooks::{self, C},
};

/// Scenario: Each Yes/No case
#[test]
fn each_yes_no_case() {
    let sheet = support::sheet(workbooks::one_sheet(vec![
        vec![C::Bool(true)],
        vec![C::Bool(false)],
    ]));
    let column = ColumnSpec::of(ColumnType::YesNo);
    let read = |c: &Cell| stored_and_shown(c, &column).map(|(v, _)| v);
    let yes = Some(Value::YesNo(true));
    let no = Some(Value::YesNo(false));

    assert_eq!(
        read(sheet.rows[0].cell(0).unwrap()),
        yes,
        "an Excel TRUE cell"
    );
    assert_eq!(
        read(sheet.rows[1].cell(0).unwrap()),
        no,
        "an Excel FALSE cell"
    );
    for word in ["Yes", "Y", "1", "true", "YES", "y", "True"] {
        assert_eq!(read(&Cell::text(word)), yes, "{word}");
    }
    for word in ["No", "N", "0", "false", "NO", "n", "FALSE"] {
        assert_eq!(read(&Cell::text(word)), no, "{word}");
    }
    assert_eq!(read(&Cell::text("maybe")), None);
}
