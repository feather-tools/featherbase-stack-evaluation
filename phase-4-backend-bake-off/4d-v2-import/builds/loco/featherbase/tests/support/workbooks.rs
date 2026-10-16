//! Workbooks generated in code (rust_xlsxwriter), so every test file is
//! visible in the test that uses it.

use rust_xlsxwriter::{Format, Formula, Workbook};

/// One cell to write.
#[derive(Clone, Debug)]
#[allow(dead_code)] // Blank cells arrive with the messy-file scenarios.
pub enum C {
    Blank,
    Text(String),
    Num(f64),
    /// A number with an Excel format code.
    NumF(f64, &'static str),
    Bool(bool),
    /// A formula and the value saved with it.
    Formula(&'static str, &'static str),
}

pub fn t(s: &str) -> C {
    C::Text(s.to_string())
}

/// An Excel serial for a date and time.
pub fn serial(y: i32, m: u32, d: u32, h: u32, mi: u32, s: f64) -> f64 {
    let date = chrono::NaiveDate::from_ymd_opt(y, m, d).expect("date");
    let base = chrono::NaiveDate::from_ymd_opt(1899, 12, 30).expect("base");
    #[allow(clippy::cast_precision_loss)]
    let days = (date - base).num_days() as f64;
    days + (f64::from(h) * 3600.0 + f64::from(mi) * 60.0 + s) / 86_400.0
}

pub struct SheetSpec {
    pub name: String,
    pub hidden: bool,
    pub rows: Vec<Vec<C>>,
}

pub fn sheet(name: &str, rows: Vec<Vec<C>>) -> SheetSpec {
    SheetSpec {
        name: name.to_string(),
        hidden: false,
        rows,
    }
}

/// Writes a workbook with these sheets.
pub fn xlsx(sheets: Vec<SheetSpec>) -> Vec<u8> {
    let mut wb = Workbook::new();
    for spec in &sheets {
        let ws = wb.add_worksheet();
        ws.set_name(&spec.name).expect("sheet name");
        for (r, row) in spec.rows.iter().enumerate() {
            let r = u32::try_from(r).expect("row");
            for (c, cell) in row.iter().enumerate() {
                let c = u16::try_from(c).expect("col");
                match cell {
                    C::Blank => {}
                    C::Text(s) => {
                        ws.write_string(r, c, s).expect("write");
                    }
                    C::Num(n) => {
                        ws.write_number(r, c, *n).expect("write");
                    }
                    C::NumF(n, code) => {
                        ws.write_number_with_format(r, c, *n, &Format::new().set_num_format(*code))
                            .expect("write");
                    }
                    C::Bool(b) => {
                        ws.write_boolean(r, c, *b).expect("write");
                    }
                    C::Formula(f, result) => {
                        ws.write_formula(r, c, Formula::new(*f).set_result(*result))
                            .expect("write");
                    }
                }
            }
        }
        if spec.hidden {
            ws.set_hidden(true);
        }
    }
    // Excel can't hide the active sheet: make the first visible one active.
    if let Some(i) = sheets.iter().position(|s| !s.hidden) {
        wb.worksheet_from_index(i).expect("sheet").set_active(true);
    }
    wb.save_to_buffer().expect("workbook")
}

/// One sheet, "Sheet1" unless named.
pub fn one_sheet(rows: Vec<Vec<C>>) -> Vec<u8> {
    xlsx(vec![sheet("Suppliers", rows)])
}

/// A header row then data rows, in one sheet called Suppliers.
pub fn table(headers: &[&str], rows: Vec<Vec<C>>) -> Vec<u8> {
    let mut all = vec![headers.iter().map(|h| t(h)).collect()];
    all.extend(rows);
    one_sheet(all)
}

/// A clean supplier list: Name, Code, Rating, Active, Since; `n` rows.
pub fn suppliers(n: usize) -> Vec<u8> {
    let rows = (1..=n)
        .map(|i| {
            #[allow(clippy::cast_precision_loss)]
            let i_f = i as f64;
            vec![
                t(&format!("Supplier {i:02}")),
                t(&format!("SUP-{i:03}")),
                C::Num(f64::from(u32::try_from(i % 5).unwrap_or(0) + 1)),
                C::Bool(i % 3 != 0),
                C::NumF(serial(2020, 1, 1, 0, 0, 0.0) + i_f, "dd/mm/yyyy"),
            ]
        })
        .collect();
    table(&["Name", "Code", "Rating", "Active", "Since"], rows)
}

/// Removes the saved values of formula cells (by reference, e.g. "A2") from
/// the first sheet, as a workbook saved without calculating would hold them.
pub fn without_formula_values(bytes: &[u8], refs: &[&str]) -> Vec<u8> {
    edit_first_sheet(bytes, |mut xml| {
        for r in refs {
            let re = regex::Regex::new(&format!(r#"(<c r="{r}"[^>]*>)(<f>[^<]*</f>)<v>[^<]*</v>"#))
                .unwrap();
            xml = re.replace(&xml, "$1$2").into_owned();
        }
        xml
    })
}

/// Rewrites the first sheet's XML in a workbook.
pub fn edit_first_sheet(bytes: &[u8], mut edit: impl FnMut(String) -> String) -> Vec<u8> {
    use std::io::{Read, Write};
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

/// An old-format .xls stand-in: an OLE compound file with a Workbook stream.
pub fn old_excel() -> Vec<u8> {
    use std::io::Write;
    let mut cf = cfb::CompoundFile::create(std::io::Cursor::new(Vec::new())).unwrap();
    cf.create_stream("/Workbook")
        .unwrap()
        .write_all(&[0x09, 0x08, 0x10, 0x00])
        .unwrap();
    cf.flush().unwrap();
    cf.into_inner().into_inner()
}

/// A password-protected .xlsx: an OLE compound file holding EncryptionInfo
/// and EncryptedPackage streams.
pub fn encrypted() -> Vec<u8> {
    use std::io::Write;
    let mut cf = cfb::CompoundFile::create(std::io::Cursor::new(Vec::new())).unwrap();
    cf.create_stream("/EncryptionInfo")
        .unwrap()
        .write_all(&[4, 0, 4, 0])
        .unwrap();
    cf.create_stream("/EncryptedPackage")
        .unwrap()
        .write_all(&[0; 64])
        .unwrap();
    cf.flush().unwrap();
    cf.into_inner().into_inner()
}

/// Adds `n` styled empty rows below the data of the first sheet.
pub fn with_styled_empty_rows(bytes: Vec<u8>, n: u32) -> Vec<u8> {
    let rows_now = {
        let xml_rows = regex::Regex::new(r#"<row r="(\d+)""#).unwrap();
        let mut last = 0u32;
        edit_first_sheet(&bytes, |xml| {
            for c in xml_rows.captures_iter(&xml) {
                last = last.max(c[1].parse().unwrap());
            }
            xml
        });
        last
    };
    edit_first_sheet(&bytes, |xml| {
        let extra: String = (1..=n)
            .map(|i| {
                let r = rows_now + i;
                format!(r#"<row r="{r}"><c r="A{r}" s="0"/><c r="B{r}" s="0"/></row>"#)
            })
            .collect();
        xml.replace("</sheetData>", &format!("{extra}</sheetData>"))
    })
}
