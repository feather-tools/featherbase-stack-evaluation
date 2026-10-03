//! Rows to fix, as the SPA sees them.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::tables::ColumnHeader;

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct CellView {
    #[ts(type = "number")]
    pub column_id: i64,
    /// The current value, as written or typed.
    pub text: String,
    /// The file's value, when it differs from the current one.
    #[ts(optional)]
    pub original: Option<String>,
    /// The reason this cell doesn't fit, if it doesn't.
    #[ts(optional)]
    pub problem: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct CommentView {
    pub who: String,
    pub when: String,
    pub text: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct RowToFixView {
    #[ts(type = "number")]
    pub id: i64,
    pub row_number: u32,
    #[ts(type = "number")]
    pub import_id: i64,
    pub file_name: String,
    /// "add" or "update".
    pub action: String,
    /// "open", "added", "updated" or "discarded".
    pub status: String,
    #[ts(type = "number")]
    pub version: i64,
    pub cells: Vec<CellView>,
    /// Every problem, "; "-separated, value problems first.
    pub reason: String,
    pub fits_now: bool,
    pub can_fix: bool,
    pub can_save: bool,
    #[ts(optional)]
    pub discarded_reason: Option<String>,
    /// Whom the row is assigned to.
    #[ts(optional)]
    pub assigned_to: Option<crate::dtos::imports::NamedRef>,
    pub comments: Vec<CommentView>,
}

/// A fix offered for a group of rows with one problem.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct FixOffer {
    /// "round", "add_option", "fill" or "long_text".
    pub kind: String,
    #[ts(type = "number")]
    pub column_id: i64,
    /// "Round all 3", "Add Pune as an option", "Fill all with…", "Make Notes Long text".
    pub label: String,
    #[ts(optional)]
    pub value: Option<String>,
    pub count: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ImportFilter {
    #[ts(type = "number")]
    pub id: i64,
    pub file_name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct RowsToFixView {
    pub open_count: u32,
    /// Rows matching the filters (the list shows a page of them).
    pub total: u32,
    pub page: u32,
    pub page_size: u32,
    pub columns: Vec<ColumnHeader>,
    pub rows: Vec<RowToFixView>,
    pub fixes: Vec<FixOffer>,
    pub imports: Vec<ImportFilter>,
    /// The problems present, for the filter.
    pub problems: Vec<String>,
    pub can_fix: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct CellEdit {
    #[ts(type = "number")]
    pub column_id: i64,
    pub text: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct EditRequest {
    /// The row's version when I opened it.
    #[ts(type = "number")]
    pub version: i64,
    pub cells: Vec<CellEdit>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct GroupFixRequest {
    pub kind: String,
    #[ts(type = "number")]
    pub column_id: i64,
    #[ts(optional)]
    pub value: Option<String>,
    /// Only these rows; all rows with the problem when absent.
    #[ts(optional, type = "Array<number>")]
    pub rows: Option<Vec<i64>>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct DiscardRequest {
    pub reason: String,
}
