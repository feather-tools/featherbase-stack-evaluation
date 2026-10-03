//! The import's JSON contract: what I changed on the review (`ImportChoices`,
//! only the overrides; everything else is chosen for me), and what the
//! review, the preview and an import line show.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::spreadsheet::{
    cell_values::Decimals,
    formats::{Currency, TimePrecision},
};

/// The person's own settings when the profile has none (from the browser).
#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct BrowserSettings {
    pub time_zone: Option<String>,
    pub date_order: Option<String>,
    pub country: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum HeaderChoice {
    Row { row: u32 },
    NoHeader,
}

/// Where the rows go, when I chose it: a new table, or an existing one.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DestinationChoice {
    New,
    Existing {
        #[ts(type = "number")]
        table_id: i64,
    },
}

/// What I changed for one file column. Absent fields keep the app's choice.
#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ColumnChoice {
    pub position: u32,
    #[ts(optional)]
    pub name: Option<String>,
    #[ts(optional)]
    pub col_type: Option<String>,
    #[ts(optional)]
    pub skip: Option<bool>,
    #[ts(optional)]
    pub required: Option<bool>,
    #[ts(optional)]
    pub unique: Option<bool>,
    #[ts(optional)]
    pub key: Option<bool>,
    #[ts(
        optional,
        type = "{ kind: \"General\" } | { kind: \"Places\", places: number }"
    )]
    pub decimals: Option<Decimals>,
    #[ts(optional, type = "string")]
    pub currency: Option<Currency>,
    #[ts(optional, type = "string")]
    pub time_shown_to: Option<TimePrecision>,
    #[ts(optional)]
    pub time_zone: Option<String>,
    #[ts(optional)]
    pub keep_spaces: Option<bool>,
    /// "day/month" or "month/day", for dates written as text.
    #[ts(optional)]
    pub date_order: Option<String>,
    /// Plain numbers into Percent read as fractions.
    #[ts(optional)]
    pub percent_fractions: Option<bool>,
    /// Links or phone numbers kept as written; choice spellings kept apart.
    #[ts(optional)]
    pub keep_as_written: Option<bool>,
    /// Two-letter country for phone numbers without a code.
    #[ts(optional)]
    pub phone_country: Option<String>,
    /// For a Link column: the table it links to.
    #[ts(optional, type = "number")]
    pub link_to: Option<i64>,
    /// Into an existing table: the table column this file column goes into.
    #[ts(optional, type = "number")]
    pub map_to: Option<i64>,
    /// Into an existing table: add this file column as a new column.
    #[ts(optional)]
    pub add_column: Option<bool>,
}

/// Everything I changed on the review; the server fills in the rest.
#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ImportChoices {
    #[ts(optional)]
    pub sheet: Option<String>,
    #[ts(optional)]
    pub header: Option<HeaderChoice>,
    #[ts(optional, type = "number")]
    pub module_id: Option<i64>,
    #[ts(optional)]
    pub destination: Option<DestinationChoice>,
    #[ts(optional)]
    pub table_name: Option<String>,
    /// Which file column is the display column (records show as it).
    #[ts(optional)]
    pub display_column: Option<u32>,
    #[serde(default)]
    pub columns: Vec<ColumnChoice>,
    /// Into an existing table: "add", "update" or "update_or_add".
    #[ts(optional)]
    pub mode: Option<String>,
    /// The column rows match on (the key, or a unique column I choose).
    #[ts(optional, type = "number")]
    pub match_column: Option<i64>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ReviewRequest {
    #[serde(default)]
    pub choices: ImportChoices,
    #[serde(default)]
    pub browser: BrowserSettings,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct StartRequest {
    pub upload: String,
    #[serde(default)]
    pub choices: ImportChoices,
    #[serde(default)]
    pub browser: BrowserSettings,
    /// The row numbers the preview on screen sent to Rows to fix.
    #[serde(default)]
    pub previewed_to_fix_rows: Vec<u32>,
    /// The number typed to confirm a large update.
    #[ts(optional)]
    pub typed_count: Option<u32>,
    /// Into an existing table: the table columns the preview mapped to.
    #[serde(default)]
    pub mapped: Vec<MappedColumn>,
}

/// A table column the preview mapped a file column to.
#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct MappedColumn {
    #[ts(type = "number")]
    pub column_id: i64,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct NamedRef {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct SheetView {
    pub name: String,
    pub hidden: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct GridRow {
    pub number: u32,
    pub cells: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct UploadView {
    pub id: String,
    pub file_name: String,
    pub sheets: Vec<SheetView>,
    /// The sheet chosen for me.
    pub chosen_sheet: Option<String>,
}

/// A note on a column about something chosen or done for me, with the
/// control that overrides it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct Note {
    pub text: String,
    /// "keep_spaces", "decimals", "currency", "time_shown_to", "time_zone".
    #[ts(optional)]
    pub action: Option<String>,
    /// The label of the control ("Keep them", "Change").
    #[ts(optional)]
    pub action_label: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct RowValue {
    pub row: u32,
    pub value: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ColumnView {
    pub position: u32,
    pub header: String,
    pub name: String,
    /// "Saved as “Code (2)”: another column is called Code."
    #[ts(optional)]
    pub name_note: Option<String>,
    pub skipped: bool,
    pub col_type: String,
    pub type_reason: String,
    pub samples: Vec<String>,
    pub fit: u32,
    pub total: u32,
    /// "all 40 fit" or "2 of 40 don't fit".
    pub fit_text: String,
    pub dont_fit: Vec<RowValue>,
    pub notes: Vec<Note>,
    pub required: bool,
    pub unique: bool,
    pub key: bool,
    pub display: bool,
    #[ts(type = "{ kind: \"General\" } | { kind: \"Places\", places: number }")]
    pub decimals: Decimals,
    #[ts(optional)]
    pub currency: Option<String>,
    pub time_shown_to: String,
    pub time_zone: String,
    pub keep_spaces: bool,
    /// The column's options (choices).
    pub options: Vec<String>,
    /// The order dates written as text are read in.
    #[ts(optional)]
    pub date_order: Option<String>,
    pub percent_fractions: bool,
    pub keep_as_written: bool,
    pub phone_country: String,
    #[ts(optional, type = "number")]
    pub link_to: Option<i64>,
    /// "2 blank in a required column"
    #[ts(optional)]
    pub blank_required: Option<String>,
    /// "1 repeated key"
    #[ts(optional)]
    pub repeated: Option<String>,
    /// Into an existing table: the table column it goes into.
    #[ts(optional, type = "number")]
    pub maps_to: Option<i64>,
    /// Into an existing table: added as a new column.
    pub added: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct PreviewView {
    pub will_add: u32,
    pub will_update: u32,
    pub unchanged: u32,
    pub to_fix: u32,
    /// "37 will be added · 3 will go to Rows to fix"
    pub counts_text: String,
    pub groups: Vec<String>,
    #[ts(optional)]
    pub left_out: Option<String>,
    #[ts(optional)]
    pub warning: Option<String>,
    pub button_label: String,
    /// More than 1,000 updates: the number I must type before it starts.
    #[ts(optional)]
    pub confirm_count: Option<u32>,
    /// The rows the preview sends to Rows to fix (sent back on Import).
    pub to_fix_rows: Vec<u32>,
}

/// A table, with its module, as a destination.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct TableRefView {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub module: String,
    /// "3 of 3 columns match"
    pub matching: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct DestinationView {
    /// "new" or "existing".
    pub kind: String,
    /// The existing table chosen, when `kind` is "existing".
    #[ts(optional)]
    pub table: Option<TableRefView>,
    /// Existing tables matching at least half the file's columns, best first.
    pub candidates: Vec<TableRefView>,
    pub module: NamedRef,
    pub table_name: String,
    /// False while the name is the one made from the file name.
    pub table_name_chosen_by_you: bool,
    /// "A new table" is offered only where I can create tables.
    pub new_offered: bool,
    #[ts(optional)]
    pub name_problem: Option<String>,
    /// "Import into Suppliers", offered when the name is taken.
    #[ts(optional)]
    pub existing_offer: Option<NamedRef>,
    pub modules: Vec<NamedRef>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct Review {
    pub upload: UploadView,
    pub sheet: String,
    pub first_rows: Vec<GridRow>,
    pub width: u32,
    #[ts(optional)]
    pub header_row: Option<u32>,
    pub header_chosen_by_you: bool,
    pub destination: DestinationView,
    pub columns: Vec<ColumnView>,
    pub types: Vec<String>,
    /// Tables a column can link to (those I can view).
    pub link_targets: Vec<TableRefView>,
    /// Into an existing table: its columns, to map file columns to.
    pub table_columns: Vec<TableColumnView>,
    /// Into an existing table: whether I may add a file column as a new one.
    pub can_add_columns: bool,
    /// Into an existing table: add, update or both, and the match column.
    #[ts(optional)]
    pub mode: Option<ModeView>,
    pub preview: PreviewView,
    /// Why I can't continue, if anything stops me.
    pub blocking: Vec<String>,
    pub can_import: bool,
}

/// A column of the destination table.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct TableColumnView {
    #[ts(type = "number")]
    pub id: i64,
    pub name: String,
    pub col_type: String,
    pub required: bool,
    pub unique: bool,
    pub key: bool,
}

/// How rows go into an existing table.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ModeView {
    /// "add", "update" or "update_or_add".
    pub mode: String,
    pub chosen_by_you: bool,
    /// The modes offered, in order.
    pub offered: Vec<NamedMode>,
    /// The column rows match on, when updating.
    #[ts(optional, type = "number")]
    pub match_column: Option<i64>,
    /// Columns rows can match on: the key, then unique columns.
    pub match_columns: Vec<NamedRef>,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct NamedMode {
    pub mode: String,
    pub label: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct ImportLineView {
    #[ts(type = "number")]
    pub id: i64,
    pub file_name: String,
    pub table_name: String,
    #[ts(optional, type = "number")]
    pub table_id: Option<i64>,
    pub status: String,
    #[ts(optional)]
    pub stopped_because: Option<String>,
    /// "12,000 of 50,000 imported" while it runs.
    #[ts(optional)]
    pub progress_text: Option<String>,
    pub added: u32,
    pub updated: u32,
    pub unchanged: u32,
    pub sent_to_fix: u32,
    /// "40 added", "38 added · 2 sent to Rows to fix"
    pub summary: String,
    pub who: String,
    pub when: String,
    pub can_run_again: bool,
    pub finished: bool,
    /// Only people who can edit the table may download the original file.
    pub can_download: bool,
    /// The person who ran it, the table's owner or an admin.
    pub can_undo: bool,
    /// "Undone by Siraj, 1 Oct 10:42"
    #[ts(optional)]
    pub undone_text: Option<String>,
    /// The table is in the trash.
    pub table_removed: bool,
    /// "4 of 18 left to fix"
    #[ts(optional)]
    pub left_to_fix: Option<String>,
    /// "2 more rows went to Rows to fix because the table changed after the preview"
    #[ts(optional)]
    pub more_to_fix_text: Option<String>,
    /// Someone took the new table's name first: "Import into Suppliers".
    #[ts(optional)]
    pub import_into: Option<NamedRef>,
}

/// What undoing an import would do.
#[derive(Clone, Debug, Serialize, Deserialize, TS)]
#[ts(export, export_to = "../frontend/src/bindings/")]
pub struct UndoView {
    /// "This removes Suppliers and its 40 rows.", "Sam changed 3 rows since."
    pub sentences: Vec<String>,
    /// "3 rows of Orders link to rows this import added."
    #[ts(optional)]
    pub refused: Option<String>,
}
