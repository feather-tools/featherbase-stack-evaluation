//! Reading an uploaded file into cells.
//!
//! The one entry point is [`Workbook::open`]; callers then ask for sheets and
//! read one. Hidden behind it: telling file types apart by content, calamine's
//! streaming cell reader, the number-format sidecar, sparse rows and the
//! row limit.

use std::{collections::HashMap, io::Cursor, sync::Arc};

use calamine::{DataRef, Reader, SheetVisible, Xlsx};
use serde::Serialize;

use super::{formats::CellFormat, xlsx_formats::FormatSidecar};

/// The most rows below the header one import takes.
pub const ROW_LIMIT: usize = 50_000;
/// Rows kept in memory beyond the limit, so the header can sit below a title.
const ROWS_KEPT: usize = ROW_LIMIT + 1_000;

/// What a cell holds, before any column reads it.
#[derive(Clone, Debug, PartialEq, Serialize, serde::Deserialize)]
#[serde(tag = "t", content = "v")]
pub enum Held {
    Text(String),
    Number(f64),
    Bool(bool),
    /// An Excel date-time serial number.
    DateTime(f64),
    /// An Excel error such as `#N/A`.
    Error(String),
    /// A formula saved with no value.
    FormulaWithoutValue,
}

/// A cell as kept with a waiting row: what it holds and its format code.
#[derive(Clone, Debug, PartialEq, Serialize, serde::Deserialize)]
pub struct HeldCell {
    pub held: Held,
    pub format: String,
    #[serde(default)]
    pub is_1904: bool,
}

/// One non-empty cell.
#[derive(Clone, Debug)]
pub struct Cell {
    pub held: Held,
    pub format: Arc<CellFormat>,
    pub is_1904: bool,
}

impl Cell {
    /// A cell holding text, as a CSV value or a typed fix is.
    #[must_use]
    pub fn text(s: impl Into<String>) -> Self {
        Self {
            held: Held::Text(s.into()),
            format: general(),
            is_1904: false,
        }
    }

    /// The value as the file holds it, for messages and Rows to fix: a
    /// number cell gives its held number (3.5 shown as "4" is "3.5"), except
    /// percent and date cells, which read as they show.
    #[must_use]
    pub fn written(&self) -> String {
        use super::formats::FormatKind;
        match (&self.held, &self.format.kind) {
            (Held::Number(n), FormatKind::Number { .. } | FormatKind::Currency { .. } | FormatKind::General) => {
                super::cell_values::display::general_number_f64(*n)
            }
            _ => self.shown(),
        }
    }

    /// The cell as stored with a waiting row: its held value and its format.
    #[must_use]
    pub fn to_held(&self) -> HeldCell {
        HeldCell {
            held: self.held.clone(),
            format: self.format.code.clone(),
            is_1904: self.is_1904,
        }
    }

    /// A stored cell back as a cell.
    #[must_use]
    pub fn from_held(h: &HeldCell) -> Self {
        let format = if h.format == "General" || h.format.is_empty() {
            general()
        } else {
            Arc::new(CellFormat::parse(&h.format))
        };
        Self {
            held: h.held.clone(),
            format,
            is_1904: h.is_1904,
        }
    }

    /// The text Excel shows for this cell.
    #[must_use]
    pub fn shown(&self) -> String {
        match &self.held {
            Held::Text(s) => s.clone(),
            Held::Number(n) | Held::DateTime(n) => self.format.render(*n, self.is_1904),
            Held::Bool(true) => "TRUE".into(),
            Held::Bool(false) => "FALSE".into(),
            Held::Error(e) => e.clone(),
            Held::FormulaWithoutValue => String::new(),
        }
    }
}

fn general() -> Arc<CellFormat> {
    static GENERAL: std::sync::OnceLock<Arc<CellFormat>> = std::sync::OnceLock::new();
    GENERAL.get_or_init(CellFormat::general).clone()
}

/// A row that holds something. `number` is the spreadsheet row number (1-based).
#[derive(Clone, Debug)]
pub struct SheetRow {
    pub number: u32,
    /// Sparse cells, `(zero-based column, cell)`, in column order.
    pub cells: Vec<(u32, Cell)>,
}

impl SheetRow {
    #[must_use]
    pub fn cell(&self, column: u32) -> Option<&Cell> {
        self.cells
            .binary_search_by_key(&column, |(c, _)| *c)
            .ok()
            .map(|i| &self.cells[i].1)
    }

    /// Cells that hold something a person would call filled.
    #[must_use]
    pub fn filled(&self) -> usize {
        self.cells.len()
    }
}

/// One sheet, read.
#[derive(Clone, Debug)]
pub struct Sheet {
    pub name: String,
    pub rows: Vec<SheetRow>,
    /// Rows that hold something, including any past what was kept.
    pub filled_rows: usize,
    /// One past the last column that holds something.
    pub width: u32,
}

impl Sheet {
    /// Rough bytes held, for the parsed-sheet cache.
    #[must_use]
    pub fn weight(&self) -> u32 {
        let cells: usize = self.rows.iter().map(|r| r.cells.len()).sum();
        u32::try_from(cells.saturating_mul(64).saturating_add(1024)).unwrap_or(u32::MAX)
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct SheetInfo {
    pub name: String,
    pub hidden: bool,
}

/// Why a file can't be read.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FileProblem {
    NotASpreadsheet,
    OldExcelFormat { file_name: String },
    PasswordProtected,
    TooLarge,
    Unreadable,
}

impl std::fmt::Display for FileProblem {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NotASpreadsheet => {
                write!(f, "This file isn't a spreadsheet. Upload an .xlsx or .csv file.")
            }
            Self::OldExcelFormat { file_name } => write!(
                f,
                "{file_name} is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that."
            ),
            Self::PasswordProtected => write!(
                f,
                "This workbook is password-protected. Remove the password in Excel and upload it again."
            ),
            Self::TooLarge => write!(f, "This file is larger than 50 MB."),
            Self::Unreadable => write!(f, "This file couldn't be read as a spreadsheet."),
        }
    }
}

/// The largest file accepted.
pub const MAX_BYTES: usize = 50 * 1024 * 1024;

enum Kind {
    Xlsx,
    Csv,
}

/// The one sheet of a CSV file has no name of its own.
pub const CSV_SHEET: &str = "";

/// An uploaded file, opened.
pub struct Workbook {
    bytes: Arc<Vec<u8>>,
    kind: Kind,
    sheets: Vec<SheetInfo>,
}

impl Workbook {
    /// Opens a file by its content (the name is used only in messages).
    ///
    /// # Errors
    /// A [`FileProblem`] when the file isn't one this app reads.
    pub fn open(file_name: &str, bytes: Arc<Vec<u8>>) -> Result<Self, FileProblem> {
        if bytes.len() > MAX_BYTES {
            return Err(FileProblem::TooLarge);
        }
        if bytes.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]) {
            return Err(compound_file_problem(file_name, &bytes));
        }
        if bytes.starts_with(b"PK\x03\x04") {
            let xlsx: Xlsx<_> = Xlsx::new(Cursor::new(bytes.as_slice()))
                .map_err(|_| FileProblem::NotASpreadsheet)?;
            let sheets = xlsx
                .sheets_metadata()
                .iter()
                .filter(|s| s.typ == calamine::SheetType::WorkSheet)
                .map(|s| SheetInfo {
                    name: s.name.clone(),
                    hidden: s.visible != SheetVisible::Visible,
                })
                .collect();
            return Ok(Self {
                bytes,
                kind: Kind::Xlsx,
                sheets,
            });
        }
        if looks_like_text(&bytes) {
            return Ok(Self {
                bytes,
                kind: Kind::Csv,
                sheets: vec![SheetInfo {
                    name: CSV_SHEET.to_string(),
                    hidden: false,
                }],
            });
        }
        Err(FileProblem::NotASpreadsheet)
    }

    #[must_use]
    pub fn sheets(&self) -> &[SheetInfo] {
        &self.sheets
    }

    /// The sheet chosen for me: the first visible sheet whose header row has
    /// at least two filled cells and a row below it; failing that, the first
    /// visible sheet with any data.
    ///
    /// # Errors
    /// When the file can't be read.
    pub fn chosen_sheet(&self) -> Result<Option<String>, FileProblem> {
        let mut first_with_data = None;
        for info in self.sheets.iter().filter(|s| !s.hidden) {
            let probe = self.probe(&info.name)?;
            if probe.header_with_data {
                return Ok(Some(info.name.clone()));
            }
            if probe.any_data && first_with_data.is_none() {
                first_with_data = Some(info.name.clone());
            }
        }
        Ok(first_with_data)
    }

    /// Reads one sheet into sparse rows.
    ///
    /// # Errors
    /// When the sheet can't be read.
    pub fn read_sheet(&self, name: &str) -> Result<Sheet, FileProblem> {
        match self.kind {
            Kind::Xlsx => read_xlsx(&self.bytes, name, None, Formats::Read),
            Kind::Csv => read_csv(&self.bytes, None),
        }
    }

    fn probe(&self, name: &str) -> Result<Probe, FileProblem> {
        let sheet = match self.kind {
            // Finding data and a header needs no formats.
            Kind::Xlsx => read_xlsx(&self.bytes, name, Some(64), Formats::Off)?,
            Kind::Csv => read_csv(&self.bytes, Some(64))?,
        };
        let header = sheet.rows.iter().position(|r| r.filled() >= 2);
        Ok(Probe {
            any_data: !sheet.rows.is_empty(),
            header_with_data: header.is_some_and(|h| sheet.rows.len() > h + 1),
        })
    }
}

struct Probe {
    any_data: bool,
    header_with_data: bool,
}

/// An OLE compound file is either an encrypted .xlsx or an old .xls.
fn compound_file_problem(file_name: &str, bytes: &[u8]) -> FileProblem {
    match cfb::CompoundFile::open(Cursor::new(bytes)) {
        Ok(cf) if cf.exists("/EncryptedPackage") || cf.exists("EncryptedPackage") => {
            FileProblem::PasswordProtected
        }
        Ok(_) => FileProblem::OldExcelFormat {
            file_name: file_name.to_string(),
        },
        Err(_) => FileProblem::NotASpreadsheet,
    }
}

/// Where cell formats come from.
enum Formats {
    /// The sidecar, read from the file.
    Read,
    /// None: every cell General (the fallback).
    Off,
    #[cfg(test)]
    Given(FormatSidecar),
}

fn read_xlsx(
    bytes: &[u8],
    name: &str,
    row_cap: Option<usize>,
    formats: Formats,
) -> Result<Sheet, FileProblem> {
    let mut xlsx: Xlsx<_> =
        Xlsx::new(Cursor::new(bytes)).map_err(|_| FileProblem::NotASpreadsheet)?;
    let is_1904 = xlsx.has_1904_epoch();
    let mut reader = xlsx
        .worksheet_cells_reader(name)
        .map_err(|_| FileProblem::Unreadable)?;

    // 1. The values, every cell General for now.
    let mut rows: Vec<SheetRow> = Vec::new();
    let mut filled_rows = 0usize;
    let mut width = 0u32;
    let mut current: Option<SheetRow> = None;
    let keep = row_cap.unwrap_or(ROWS_KEPT);
    let general_format = general();
    loop {
        let next = reader
            .next_cell_with_formula()
            .map_err(|_| FileProblem::Unreadable)?;
        let Some(cell) = next else { break };
        let (r, c) = cell.pos;
        let Some(held) = held_from(&cell.value, cell.formula.is_some()) else {
            continue;
        };
        if current.as_ref().is_some_and(|row| row.number != r + 1) {
            let done = current.take().expect("checked above");
            filled_rows += 1;
            if rows.len() < keep {
                rows.push(done);
            } else if row_cap.is_some() {
                break;
            }
        }
        let row = current.get_or_insert_with(|| SheetRow {
            number: r + 1,
            cells: Vec::new(),
        });
        width = width.max(c + 1);
        // Rows past those kept are only counted.
        if rows.len() < keep {
            row.cells.push((
                c,
                Cell {
                    held,
                    format: general_format.clone(),
                    is_1904,
                },
            ));
        }
    }
    if let Some(done) = current.take() {
        filled_rows += 1;
        if rows.len() < keep {
            rows.push(done);
        }
    }

    // 2. The formats of the kept cells, read only down to the last kept row:
    // styled empty rows below the data cost nothing.
    let last_row = rows.last().map(|r| r.number - 1);
    let sidecar = match (formats, last_row) {
        (_, None) | (Formats::Off, _) => None,
        (Formats::Read, Some(last)) => FormatSidecar::read(bytes, name, Some(last)),
        #[cfg(test)]
        (Formats::Given(s), _) => Some(s),
    };
    if let Some(sidecar) = sidecar {
        apply_formats(&mut rows, &sidecar, name);
    }
    for row in &mut rows {
        row.cells.sort_by_key(|(c, _)| *c);
    }
    Ok(Sheet {
        name: name.to_string(),
        rows,
        filled_rows,
        width,
    })
}

/// Text with no control characters other than tab, line breaks and NUL (a
/// NUL is a value that doesn't fit, not a reason to refuse the file), in any
/// encoding [`decode_text`] reads.
fn looks_like_text(bytes: &[u8]) -> bool {
    let cut = bytes.len() > 64 * 1024;
    let text = decode_text(&bytes[..bytes.len().min(64 * 1024)], cut);
    !text.is_empty()
        && text
            .chars()
            .all(|c| !c.is_control() || matches!(c, '\t' | '\n' | '\r' | '\0'))
}

/// Decodes a CSV the way Excel writes them: UTF-8 with or without a byte
/// order mark, UTF-16 ("Unicode Text", little or big endian, with a mark or
/// recognised by its zero bytes), and otherwise Windows-1252 (Excel's
/// "CSV (Comma delimited)" on Windows). In a sample (`cut`), a UTF-8
/// character cut at the end is dropped.
fn decode_text(bytes: &[u8], cut: bool) -> String {
    use encoding_rs::{UTF_16BE, UTF_16LE, UTF_8, WINDOWS_1252};
    let (encoding, body) = if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        (UTF_8, rest)
    } else if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        (UTF_16LE, rest)
    } else if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        (UTF_16BE, rest)
    } else if let Some(utf16) = utf16_without_mark(bytes) {
        (utf16, bytes)
    } else {
        match std::str::from_utf8(bytes) {
            Ok(_) => (UTF_8, bytes),
            Err(e) if cut && e.error_len().is_none() => (UTF_8, &bytes[..e.valid_up_to()]),
            Err(_) => (WINDOWS_1252, bytes),
        }
    };
    let body = if encoding == UTF_16LE || encoding == UTF_16BE {
        &body[..body.len() - body.len() % 2]
    } else {
        body
    };
    encoding.decode_without_bom_handling(body).0.into_owned()
}

/// UTF-16 without a byte order mark: most characters of such text are
/// ASCII, so one byte of nearly every pair is zero.
fn utf16_without_mark(bytes: &[u8]) -> Option<&'static encoding_rs::Encoding> {
    let pairs = bytes.len() / 2;
    if pairs < 2 {
        return None;
    }
    let zero_at = |offset: usize| bytes.iter().skip(offset).step_by(2).filter(|b| **b == 0).count();
    let (even, odd) = (zero_at(0), zero_at(1));
    if odd * 10 >= pairs * 9 && even * 10 < pairs {
        Some(encoding_rs::UTF_16LE)
    } else if even * 10 >= pairs * 9 && odd * 10 < pairs {
        Some(encoding_rs::UTF_16BE)
    } else {
        None
    }
}

/// The separator a CSV uses: comma, semicolon (Excel in comma-decimal
/// locales) or tab, whichever splits the first lines into the same number
/// of cells most often. Separators inside quotes don't count; a tie goes to
/// the comma.
fn sniff_delimiter(text: &str) -> u8 {
    const CANDIDATES: [u8; 3] = *b",;\t";
    let mut lines: Vec<[usize; 3]> = vec![[0; 3]];
    let mut quoted = false;
    for b in text.bytes().take(64 * 1024) {
        match b {
            b'"' => quoted = !quoted,
            b'\n' if !quoted => {
                if lines.len() == 20 {
                    break;
                }
                lines.push([0; 3]);
            }
            _ if !quoted => {
                if let Some(i) = CANDIDATES.iter().position(|c| *c == b) {
                    lines.last_mut().expect("a line")[i] += 1;
                }
            }
            _ => {}
        }
    }
    lines.retain(|l| l.iter().any(|n| *n > 0));
    let score = |i: usize| -> usize {
        let Some(first) = lines.first().map(|l| l[i]) else { return 0 };
        if first == 0 {
            return 0;
        }
        lines.iter().filter(|l| l[i] == first).count()
    };
    let mut best = 0;
    for i in 1..CANDIDATES.len() {
        if score(i) > score(best) {
            best = i;
        }
    }
    CANDIDATES[best]
}

/// Reads a CSV file: every value is text, empty cells and rows are skipped.
fn read_csv(bytes: &[u8], row_cap: Option<usize>) -> Result<Sheet, FileProblem> {
    let text = decode_text(bytes, false);
    let mut reader = csv::ReaderBuilder::new()
        .delimiter(sniff_delimiter(&text))
        .has_headers(false)
        .flexible(true)
        .from_reader(text.as_bytes());
    let keep = row_cap.unwrap_or(ROWS_KEPT);
    let mut rows = Vec::new();
    let mut filled_rows = 0usize;
    let mut width = 0u32;
    for (i, record) in reader.records().enumerate() {
        let record = record.map_err(|_| FileProblem::Unreadable)?;
        let cells: Vec<(u32, Cell)> = record
            .iter()
            .enumerate()
            .filter(|(_, v)| !v.is_empty())
            .map(|(c, v)| (u32::try_from(c).unwrap_or(u32::MAX), Cell::text(v)))
            .collect();
        if cells.is_empty() {
            continue;
        }
        filled_rows += 1;
        width = width.max(cells.last().map_or(0, |(c, _)| c + 1));
        if rows.len() < keep {
            rows.push(SheetRow {
                number: u32::try_from(i + 1).unwrap_or(u32::MAX),
                cells,
            });
        } else if row_cap.is_some() {
            break;
        }
    }
    Ok(Sheet {
        name: CSV_SHEET.to_string(),
        rows,
        filled_rows,
        width,
    })
}

/// Gives each kept cell its format from the sidecar. When any position
/// disagrees with calamine's, every cell stays General instead (values are
/// right either way).
fn apply_formats(rows: &mut [SheetRow], sidecar: &FormatSidecar, name: &str) {
    let mut xfs = Vec::new();
    for row in rows.iter() {
        for (c, _) in &row.cells {
            match sidecar.xf_at(row.number - 1, *c) {
                Some(xf) => xfs.push(xf),
                None => {
                    tracing::warn!(
                        sheet = name,
                        "cell positions from the format sidecar disagree with calamine; reading with General formats"
                    );
                    return;
                }
            }
        }
    }
    let mut formats_seen: HashMap<u32, Arc<CellFormat>> = HashMap::new();
    let mut xfs = xfs.into_iter();
    for row in rows.iter_mut() {
        for (_, cell) in &mut row.cells {
            let xf = xfs.next().expect("one per cell");
            let format = formats_seen.entry(xf).or_insert_with(|| sidecar.format(xf)).clone();
            // calamine and the code may disagree on date-ness; the code wins.
            if let (Held::Number(n), super::formats::FormatKind::Date { .. }) = (&cell.held, &format.kind) {
                cell.held = Held::DateTime(*n);
            }
            cell.format = format;
        }
    }
}

fn held_from(value: &DataRef<'_>, has_formula: bool) -> Option<Held> {
    Some(match value {
        DataRef::Empty if has_formula => Held::FormulaWithoutValue,
        DataRef::Empty => return None,
        DataRef::String(s) if s.is_empty() && has_formula => Held::FormulaWithoutValue,
        DataRef::String(s) if s.is_empty() => return None,
        DataRef::SharedString("") => return None,
        DataRef::String(s) | DataRef::DateTimeIso(s) | DataRef::DurationIso(s) => {
            Held::Text(s.clone())
        }
        DataRef::SharedString(s) => Held::Text((*s).to_string()),
        #[allow(clippy::cast_precision_loss)]
        DataRef::Int(i) => Held::Number(*i as f64),
        DataRef::Float(f) => Held::Number(*f),
        DataRef::Bool(b) => Held::Bool(*b),
        DataRef::DateTime(dt) => Held::DateTime(dt.as_f64()),
        DataRef::Error(e) => Held::Error(e.to_string()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::spreadsheet::formats::FormatKind;

    fn with_styled_empty_rows(rows: u32, empty: u32) -> Vec<u8> {
        let mut wb = rust_xlsxwriter::Workbook::new();
        let ws = wb.add_worksheet();
        let pct = rust_xlsxwriter::Format::new().set_num_format("0.0%");
        for r in 0..rows {
            ws.write_number_with_format(r, 0, 0.125, &pct).unwrap();
        }
        for r in rows..rows + empty {
            ws.write_blank(r, 0, &pct).unwrap();
            ws.write_blank(r, 1, &pct).unwrap();
        }
        wb.save_to_buffer().unwrap()
    }

    /// VERIFY-2 K9: styled empty rows below the data (formatting down a
    /// sheet) cost the format sidecar nothing: it stops after the last row
    /// the reader kept. Formats are still right.
    #[test]
    fn the_sidecar_stops_after_the_last_row_kept() {
        let bytes = with_styled_empty_rows(40, 20_000);
        let sheet = read_xlsx(&bytes, "Sheet1", None, Formats::Read).unwrap();
        assert_eq!(sheet.filled_rows, 40);
        assert_eq!(sheet.rows[39].cell(0).unwrap().format.kind, FormatKind::Percent { decimals: 1 });
        let seen = super::super::xlsx_formats::last_rows_seen();
        assert!(seen <= 41, "the sidecar scanned {seen} rows");
    }

    /// VERIFY-2 K9: the upload's probe needs no formats.
    #[test]
    fn the_probe_reads_no_formats() {
        let bytes = with_styled_empty_rows(5, 2_000);
        super::super::xlsx_formats::reset_rows_seen();
        let wb = Workbook::open("styled.xlsx", Arc::new(bytes)).unwrap();
        wb.chosen_sheet().unwrap();
        assert_eq!(super::super::xlsx_formats::last_rows_seen(), 0, "the probe read formats");
    }

    /// Design review item 16: when the sidecar's positions disagree with
    /// calamine's, the sheet reads with General formats rather than giving a
    /// cell another cell's format; values stay right.
    #[test]
    fn disagreeing_positions_fall_back_to_general() {
        let mut wb = rust_xlsxwriter::Workbook::new();
        let ws = wb.add_worksheet();
        ws.write_number_with_format(
            0,
            0,
            0.125,
            &rust_xlsxwriter::Format::new().set_num_format("0.00%"),
        )
        .unwrap();
        ws.write_number(0, 1, 3.0).unwrap();
        let bytes = wb.save_to_buffer().unwrap();
        // B1 would wrongly get A1's percent format from the shifted sidecar.
        let shifted = FormatSidecar::read(&bytes, "Sheet1", None)
            .unwrap()
            .shifted_one_column();
        let sheet = read_xlsx(&bytes, "Sheet1", None, Formats::Given(shifted)).unwrap();
        let b1 = sheet.rows[0].cell(1).unwrap();
        assert_eq!(
            b1.format.kind,
            FormatKind::General,
            "no misattributed format"
        );
        assert_eq!(b1.held, Held::Number(3.0));
        assert_eq!(sheet.rows[0].cell(0).unwrap().held, Held::Number(0.125));
        let with_formats = read_xlsx(&bytes, "Sheet1", None, Formats::Read).unwrap();
        assert_eq!(
            with_formats.rows[0].cell(0).unwrap().format.kind,
            FormatKind::Percent { decimals: 2 }
        );
    }
}
