//! Design review item 16: the xlsx format sidecar is safe. Cells without an
//! `r` reference keep their formats (positions still agree with calamine).
//! The fallback when positions disagree is a unit test in
//! `src/spreadsheet/workbook.rs`, since a real file can't make them disagree.

use std::io::{Read, Write};

use featherbase::spreadsheet::{formats::FormatKind, Held};

use crate::support::{
    self,
    workbooks::{self, C},
};

/// Rewrites the first sheet's XML in a workbook.
fn edit_sheet(bytes: &[u8], edit: impl Fn(String) -> String) -> Vec<u8> {
    let mut zin = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
    let mut out = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for i in 0..zin.len() {
        let mut f = zin.by_index(i).unwrap();
        let name = f.name().to_string();
        let mut content = Vec::new();
        f.read_to_end(&mut content).unwrap();
        if name == "xl/worksheets/sheet1.xml" {
            content = edit(String::from_utf8(content).unwrap()).into_bytes();
        }
        out.start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        out.write_all(&content).unwrap();
    }
    out.finish().unwrap().into_inner()
}

#[test]
fn cells_without_references_keep_their_formats() {
    let bytes = workbooks::one_sheet(vec![
        vec![C::NumF(0.125, "0.00%"), C::NumF(42.0, "00000")],
        vec![C::NumF(1234.5, "#,##0.00"), C::Num(7.0)],
    ]);
    let stripped = edit_sheet(&bytes, |xml| {
        regex::Regex::new(r#"<c r="[A-Z]+[0-9]+""#)
            .unwrap()
            .replace_all(&xml, "<c")
            .into_owned()
    });
    let sheet = support::sheet(stripped);
    let a1 = sheet.rows[0].cell(0).unwrap();
    assert_eq!(a1.format.kind, FormatKind::Percent { decimals: 2 });
    assert_eq!(sheet.rows[0].cell(1).unwrap().shown(), "00042");
    assert_eq!(sheet.rows[1].cell(1).unwrap().held, Held::Number(7.0));
}
