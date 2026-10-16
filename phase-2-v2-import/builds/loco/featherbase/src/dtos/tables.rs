//! Modules, tables, records and the profile, as the SPA sees them.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct TableSummary {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ModuleView {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub can_create_tables: bool,
    /// "Import a file…" is offered: I can create tables here, or add to or
    /// edit one of its tables.
    pub can_import: bool,
    pub tables: Vec<TableSummary>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ColumnHeader {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub col_type: String,
    pub required: bool,
    pub unique: bool,
    pub key: bool,
    pub display: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct RecordView {
    #[ts(type = "number")]
    pub id: i64,
    pub version: i32,
    /// The record as its display column shows it.
    pub shown_as: String,
    /// Shown values, aligned with the columns; blank is "".
    pub cells: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct TableView {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub module: String,
    pub columns: Vec<ColumnHeader>,
    pub records: Vec<RecordView>,
    #[ts(type = "number")]
    pub total: u64,
    /// Open rows in Rows to fix: the tab reads "Rows to fix (n)".
    pub rows_to_fix_open: u32,
    /// Its owner or an admin may remove it (send it to the trash).
    pub can_remove: bool,
    #[ts(type = "number")]
    pub page: u64,
    #[ts(type = "number")]
    pub page_size: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct MeView {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub email: String,
    pub is_admin: bool,
    pub time_zone: Option<String>,
    pub date_order: Option<String>,
    pub country: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ProfileUpdate {
    pub time_zone: Option<String>,
    pub date_order: Option<String>,
    pub country: Option<String>,
}
