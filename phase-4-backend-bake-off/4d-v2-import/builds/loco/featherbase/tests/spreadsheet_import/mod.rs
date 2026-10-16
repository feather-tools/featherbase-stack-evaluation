//! tables/spreadsheet-import: one module per requirement, one test per
//! scenario, named after it.

mod choose_a_file;
mod choose_where_the_rows_go;
pub mod existing;
mod find_the_header_row;
mod add_or_update_rows;
mod how_a_type_is_suggested;
mod import_jobs;
mod import_the_rows;
mod import_the_rows_as_things_change;
mod map_the_columns_of_an_existing_table;
mod never_lose_or_silently_change_a_value;
mod preview_the_import;
mod review_the_columns_of_a_new_table;
pub mod see_past_imports;
mod undo_an_import;
mod who_can_import;
