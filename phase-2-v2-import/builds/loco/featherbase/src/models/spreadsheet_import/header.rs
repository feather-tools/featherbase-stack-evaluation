//! Find the header row: the first row with at least two filled cells (the
//! first filled row when no row has two), and name the columns from it.

use crate::spreadsheet::Sheet;

/// The header's row number, chosen for me.
#[must_use]
pub fn find(sheet: &Sheet) -> Option<u32> {
    sheet
        .rows
        .iter()
        .find(|r| r.filled() >= 2)
        .or_else(|| sheet.rows.first())
        .map(|r| r.number)
}

/// Column names from the header row: blank cells become "Column <n>", and a
/// name already used (ignoring letter case) gets " (2)", " (3)"…
#[must_use]
pub fn names(sheet: &Sheet, header: Option<u32>) -> Vec<String> {
    let row = header.and_then(|h| sheet.rows.iter().find(|r| r.number == h));
    let raw = (0..sheet.width).map(|c| {
        row.and_then(|r| r.cell(c))
            .map(|cell| cell.shown().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Column {}", c + 1))
    });
    dedupe(raw)
}

/// Gives each name not yet taken (ignoring letter case) as is, else the first
/// free "<name> (n)".
pub fn dedupe(names: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut taken: Vec<String> = Vec::new();
    let mut out = Vec::new();
    for name in names {
        let unique = unique_name(&name, &taken);
        taken.push(unique.to_lowercase());
        out.push(unique);
    }
    out
}

/// `name`, or "<name> (n)" with the first n ≥ 2 not in `taken` (lower case).
#[must_use]
pub fn unique_name(name: &str, taken: &[String]) -> String {
    if !taken.contains(&name.to_lowercase()) {
        return name.to_string();
    }
    (2..)
        .map(|n| format!("{name} ({n})"))
        .find(|candidate| !taken.contains(&candidate.to_lowercase()))
        .unwrap_or_else(|| name.to_string())
}
