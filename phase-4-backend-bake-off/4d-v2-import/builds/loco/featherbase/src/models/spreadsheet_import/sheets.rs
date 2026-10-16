//! Parsed sheets, kept in memory between review calls: an LRU of
//! `Arc<Sheet>` in Loco's typed `shared_store`, capped by entries and by
//! estimated bytes, with a time to live. Not `ctx.cache`, which serialises
//! every value to a string (tens of MB per call for 50,000 rows). Parsing
//! runs on the blocking pool so a two-second parse doesn't stall Tokio. The
//! worker always reads the stored file, since this cache is per process.

use std::{sync::Arc, time::Duration};

use loco_rs::prelude::*;
use moka::sync::Cache;

use crate::spreadsheet::{FileProblem, Sheet, SheetInfo, Workbook};

/// A workbook's sheets and the one chosen for me.
#[derive(Clone, Debug)]
pub struct WorkbookSummary {
    pub sheets: Vec<SheetInfo>,
    pub chosen: Option<String>,
}

#[derive(Clone)]
pub struct ParsedSheets {
    sheets: Cache<(String, String), Arc<Sheet>>,
    summaries: Cache<String, Arc<WorkbookSummary>>,
}

impl Default for ParsedSheets {
    fn default() -> Self {
        Self {
            sheets: Cache::builder()
                .max_capacity(512 * 1024 * 1024)
                .weigher(|_k, v: &Arc<Sheet>| v.weight())
                .time_to_live(Duration::from_secs(15 * 60))
                .build(),
            summaries: Cache::builder()
                .max_capacity(1_000)
                .time_to_live(Duration::from_secs(15 * 60))
                .build(),
        }
    }
}

/// Turns a file problem into the 400 the person sees.
#[must_use]
pub fn problem(p: &FileProblem) -> Error {
    Error::BadRequest(p.to_string())
}

fn store(ctx: &AppContext) -> ParsedSheets {
    if let Some(s) = ctx.shared_store.get::<ParsedSheets>() {
        return s;
    }
    let s = ParsedSheets::default();
    ctx.shared_store.insert(s.clone());
    s
}

/// Opens a file on the blocking pool.
///
/// # Errors
/// A 400 with the file problem's wording.
pub async fn summarise(
    ctx: &AppContext,
    cache_key: &str,
    file_name: &str,
    bytes: Arc<Vec<u8>>,
) -> Result<Arc<WorkbookSummary>> {
    let store = store(ctx);
    if let Some(s) = store.summaries.get(cache_key) {
        return Ok(s);
    }
    let name = file_name.to_string();
    let summary = tokio::task::spawn_blocking(move || {
        let wb = Workbook::open(&name, bytes)?;
        Ok::<_, FileProblem>(WorkbookSummary {
            sheets: wb.sheets().to_vec(),
            chosen: wb.chosen_sheet()?,
        })
    })
    .await
    .map_err(|e| Error::Message(e.to_string()))?
    .map_err(|p| problem(&p))?;
    let summary = Arc::new(summary);
    store
        .summaries
        .insert(cache_key.to_string(), summary.clone());
    Ok(summary)
}

/// Reads one sheet, from the cache when it is there.
///
/// # Errors
/// A 400 with the file problem's wording.
pub async fn sheet(
    ctx: &AppContext,
    cache_key: &str,
    file_name: &str,
    bytes: Arc<Vec<u8>>,
    sheet_name: &str,
) -> Result<Arc<Sheet>> {
    let store = store(ctx);
    let key = (cache_key.to_string(), sheet_name.to_string());
    if let Some(s) = store.sheets.get(&key) {
        return Ok(s);
    }
    let sheet = read_sheet(file_name, bytes, sheet_name).await?;
    store.sheets.insert(key, sheet.clone());
    Ok(sheet)
}

/// Reads one sheet without the cache (the worker's path).
///
/// # Errors
/// A 400 with the file problem's wording.
pub async fn read_sheet(
    file_name: &str,
    bytes: Arc<Vec<u8>>,
    sheet_name: &str,
) -> Result<Arc<Sheet>> {
    let name = file_name.to_string();
    let sheet_name = sheet_name.to_string();
    tokio::task::spawn_blocking(move || {
        Workbook::open(&name, bytes)?
            .read_sheet(&sheet_name)
            .map(Arc::new)
    })
    .await
    .map_err(|e| Error::Message(e.to_string()))?
    .map_err(|p| problem(&p))
}
