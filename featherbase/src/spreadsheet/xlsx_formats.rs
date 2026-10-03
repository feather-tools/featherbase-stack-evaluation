//! The number-format sidecar for .xlsx.
//!
//! calamine reduces a cell's format to "date or not", but the spec needs
//! percent, currency, decimal places and codes such as `00000`. This reads
//! `xl/styles.xml` (`numFmts`, `cellXfs`) and streams the sheet's XML for each
//! cell's style index `s`, with the zip and quick-xml crates calamine uses.
//!
//! Written defensively: a `<c>` without `r` takes the next column in its row
//! and a `<row>` without `r` the next row, as Excel reads them; a missing `s`
//! is style 0. The caller checks every position against calamine's and, on
//! any disagreement, reads the sheet with General formats instead.

use std::{
    collections::HashMap,
    io::{Cursor, Read},
    sync::Arc,
};

use quick_xml::{events::Event, Reader};

use super::formats::CellFormat;

#[cfg(test)]
thread_local! {
    static ROWS_SEEN: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
}

/// How many `<row>`s the last sidecar read on this thread visited.
#[cfg(test)]
pub fn last_rows_seen() -> u32 {
    ROWS_SEEN.with(std::cell::Cell::get)
}

#[cfg(test)]
pub fn reset_rows_seen() {
    ROWS_SEEN.with(|c| c.set(0));
}

pub struct FormatSidecar {
    /// Format per cellXfs index.
    xfs: Vec<Arc<CellFormat>>,
    /// Style index per (row, column), zero-based, for every `<c>` seen.
    cells: HashMap<(u32, u32), u32>,
}

impl FormatSidecar {
    /// Reads the formats of one sheet down to `last_row` (zero-based; all
    /// rows when `None`), streaming the sheet's XML from the zip; `None` when
    /// anything is unexpected, in which case formats are General and values
    /// are still right.
    #[must_use]
    pub fn read(bytes: &[u8], sheet_name: &str, last_row: Option<u32>) -> Option<Self> {
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).ok()?;
        let xfs = read_styles(&mut zip).unwrap_or_default();
        let path = sheet_path(&mut zip, sheet_name)?;
        let part = zip.by_name(&path).ok()?;
        let cells = read_cell_styles(std::io::BufReader::new(part), last_row.unwrap_or(u32::MAX))?;
        Some(Self { xfs, cells })
    }

    /// The style index at a position, or `None` when the sidecar saw no cell
    /// there (a disagreement with calamine).
    #[must_use]
    pub fn xf_at(&self, row: u32, col: u32) -> Option<u32> {
        self.cells.get(&(row, col)).copied()
    }

    /// The same formats with every position shifted one column right, so
    /// they disagree with calamine's (tests the fallback).
    #[cfg(test)]
    #[must_use]
    pub fn shifted_one_column(mut self) -> Self {
        self.cells = self
            .cells
            .into_iter()
            .map(|((r, c), s)| ((r, c + 1), s))
            .collect();
        self
    }

    #[must_use]
    pub fn format(&self, xf: u32) -> Arc<CellFormat> {
        self.xfs
            .get(xf as usize)
            .cloned()
            .unwrap_or_else(CellFormat::general)
    }
}

fn read_part<R: Read + std::io::Seek>(zip: &mut zip::ZipArchive<R>, path: &str) -> Option<String> {
    let mut file = zip.by_name(path).ok()?;
    let mut s = String::new();
    file.read_to_string(&mut s).ok()?;
    Some(s)
}

fn attr(e: &quick_xml::events::BytesStart<'_>, key: &[u8]) -> Option<String> {
    e.attributes()
        .flatten()
        .find(|a| a.key.as_ref() == key || a.key.local_name().as_ref() == key)
        .and_then(|a| {
            let raw = String::from_utf8_lossy(&a.value).into_owned();
            quick_xml::escape::unescape(&raw)
                .ok()
                .map(std::borrow::Cow::into_owned)
        })
}

fn read_styles<R: Read + std::io::Seek>(
    zip: &mut zip::ZipArchive<R>,
) -> Option<Vec<Arc<CellFormat>>> {
    let xml = read_part(zip, "xl/styles.xml")?;
    let mut custom: HashMap<u32, String> = HashMap::new();
    let mut xf_ids: Vec<u32> = Vec::new();
    let mut reader = Reader::from_str(&xml);
    let mut in_cell_xfs = false;
    loop {
        match reader.read_event().ok()? {
            Event::Start(e) | Event::Empty(e) => match e.local_name().as_ref() {
                b"numFmt" => {
                    if let (Some(id), Some(code)) = (attr(&e, b"numFmtId"), attr(&e, b"formatCode"))
                    {
                        if let Ok(id) = id.parse() {
                            custom.insert(id, code);
                        }
                    }
                }
                b"cellXfs" => in_cell_xfs = true,
                b"xf" if in_cell_xfs => {
                    xf_ids.push(
                        attr(&e, b"numFmtId")
                            .and_then(|v| v.parse().ok())
                            .unwrap_or(0),
                    );
                }
                _ => {}
            },
            Event::End(e) if e.local_name().as_ref() == b"cellXfs" => in_cell_xfs = false,
            Event::Eof => break,
            _ => {}
        }
    }
    let mut by_id: HashMap<u32, Arc<CellFormat>> = HashMap::new();
    Some(
        xf_ids
            .into_iter()
            .map(|id| {
                by_id
                    .entry(id)
                    .or_insert_with(|| {
                        let code = custom.get(&id).cloned().unwrap_or_else(|| {
                            ssfmt::format_code_from_id(id)
                                .map_or_else(|| "General".to_string(), ToString::to_string)
                        });
                        Arc::new(CellFormat::parse(&code))
                    })
                    .clone()
            })
            .collect(),
    )
}

/// Finds a sheet's part path from `xl/workbook.xml` and its relationships.
fn sheet_path<R: Read + std::io::Seek>(
    zip: &mut zip::ZipArchive<R>,
    sheet_name: &str,
) -> Option<String> {
    let workbook = read_part(zip, "xl/workbook.xml")?;
    let mut reader = Reader::from_str(&workbook);
    let mut rel_id = None;
    loop {
        match reader.read_event().ok()? {
            Event::Start(e) | Event::Empty(e) if e.local_name().as_ref() == b"sheet" => {
                if attr(&e, b"name").as_deref() == Some(sheet_name) {
                    rel_id = attr(&e, b"id");
                    break;
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }
    let rel_id = rel_id?;
    let rels = read_part(zip, "xl/_rels/workbook.xml.rels")?;
    let mut reader = Reader::from_str(&rels);
    loop {
        match reader.read_event().ok()? {
            Event::Start(e) | Event::Empty(e) if e.local_name().as_ref() == b"Relationship" => {
                if attr(&e, b"Id").as_deref() == Some(rel_id.as_str()) {
                    let target = attr(&e, b"Target")?;
                    return Some(if let Some(abs) = target.strip_prefix('/') {
                        abs.to_string()
                    } else {
                        format!("xl/{target}")
                    });
                }
            }
            Event::Eof => return None,
            _ => {}
        }
    }
}

/// Zero-based (row, column) from a reference such as "B12".
fn parse_ref(r: &str) -> Option<(u32, u32)> {
    let letters: String = r.chars().take_while(char::is_ascii_alphabetic).collect();
    let digits = &r[letters.len()..];
    if letters.is_empty() || digits.is_empty() {
        return None;
    }
    let mut col = 0u32;
    for ch in letters.chars() {
        col = col
            .checked_mul(26)?
            .checked_add(u32::from(ch.to_ascii_uppercase() as u8 - b'A' + 1))?;
    }
    let row: u32 = digits.parse().ok()?;
    Some((row.checked_sub(1)?, col.checked_sub(1)?))
}

/// Style index per cell that holds something (`<v>`, `<is>` or `<f>`), down
/// to row `last_row`. Styled empty cells, which formatting down a sheet
/// produces by the hundred thousand, are skipped.
fn read_cell_styles<R: std::io::BufRead>(xml: R, last_row: u32) -> Option<HashMap<(u32, u32), u32>> {
    #[cfg(test)]
    reset_rows_seen();
    let mut reader = Reader::from_reader(xml);
    let mut buf = Vec::new();
    let mut cells = HashMap::new();
    let mut row: Option<u32> = None;
    let mut next_col = 0u32;
    let mut open: Option<((u32, u32), u32, bool)> = None;
    loop {
        buf.clear();
        match reader.read_event_into(&mut buf).ok()? {
            Event::Start(e) | Event::Empty(e) if e.local_name().as_ref() == b"row" => {
                let r = match attr(&e, b"r").and_then(|r| r.parse::<u32>().ok()) {
                    Some(r) => r.checked_sub(1)?,
                    None => row.map_or(0, |r| r + 1),
                };
                if r > last_row {
                    break;
                }
                #[cfg(test)]
                ROWS_SEEN.with(|c| c.set(c.get() + 1));
                row = Some(r);
                next_col = 0;
            }
            Event::Start(e) if e.local_name().as_ref() == b"c" => {
                let pos = match attr(&e, b"r").as_deref().and_then(parse_ref) {
                    Some(pos) => pos,
                    None => (row?, next_col),
                };
                let s = attr(&e, b"s").and_then(|s| s.parse().ok()).unwrap_or(0);
                next_col = pos.1 + 1;
                open = Some((pos, s, false));
            }
            Event::Empty(e) if e.local_name().as_ref() == b"c" => {
                // A styled empty cell: no value, nothing to keep.
                let pos = match attr(&e, b"r").as_deref().and_then(parse_ref) {
                    Some(pos) => pos,
                    None => (row?, next_col),
                };
                next_col = pos.1 + 1;
            }
            Event::Start(e) | Event::Empty(e)
                if matches!(e.local_name().as_ref(), b"v" | b"is" | b"f") =>
            {
                if let Some(o) = open.as_mut() {
                    o.2 = true;
                }
            }
            Event::End(e) if e.local_name().as_ref() == b"c" => {
                if let Some((pos, s, true)) = open.take() {
                    cells.insert(pos, s);
                }
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Some(cells)
}

#[cfg(test)]
mod tests {
    use super::{parse_ref, FormatSidecar};

    /// VERIFY-1 K9: styled empty cells (formatting down a sheet) are not
    /// kept; only cells that hold something.
    #[test]
    fn styled_empty_cells_are_not_kept() {
        let mut wb = rust_xlsxwriter::Workbook::new();
        let ws = wb.add_worksheet();
        let money = rust_xlsxwriter::Format::new().set_num_format("0.00");
        ws.write_number_with_format(0, 0, 1.5, &money).unwrap();
        for r in 1..2_000 {
            ws.write_blank(r, 0, &money).unwrap();
        }
        let bytes = wb.save_to_buffer().unwrap();
        let sidecar = FormatSidecar::read(&bytes, "Sheet1", None).unwrap();
        assert_eq!(sidecar.cells.len(), 1);
    }

    /// The sidecar stops after the last row asked for.
    #[test]
    fn the_sidecar_stops_after_the_last_row_asked_for() {
        let mut wb = rust_xlsxwriter::Workbook::new();
        let ws = wb.add_worksheet();
        for r in 0..100 {
            ws.write_number(r, 0, f64::from(r)).unwrap();
        }
        let bytes = wb.save_to_buffer().unwrap();
        let sidecar = FormatSidecar::read(&bytes, "Sheet1", Some(9)).unwrap();
        assert_eq!(sidecar.cells.len(), 10);
    }

    #[test]
    fn references() {
        assert_eq!(parse_ref("A1"), Some((0, 0)));
        assert_eq!(parse_ref("B12"), Some((11, 1)));
        assert_eq!(parse_ref("AA3"), Some((2, 26)));
        assert_eq!(parse_ref("3"), None);
    }
}
