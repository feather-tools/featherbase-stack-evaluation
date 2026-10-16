#![allow(elided_lifetimes_in_paths)]
#![allow(clippy::wildcard_imports)]
pub use sea_orm_migration::prelude::*;
mod m20220101_000001_users;

mod m20261003_031319_add_profile_to_users;
mod m20261003_031327_modules;
mod m20261003_032049_tables;
mod m20261003_032153_columns;
mod m20261003_032256_table_rights;
mod m20261003_032356_module_rights;
mod m20261003_032457_record_changes;
mod m20261003_032601_uploads;
mod m20261003_032711_imports;
mod m20261003_032814_import_columns;
mod m20261003_032920_added_records;
mod m20261003_033028_import_progresses;
mod m20261003_050017_add_phase_to_import_progresses;
mod m20261003_053954_rows_to_fix;
mod m20261003_084534_row_comments;
pub struct Migrator;

#[async_trait::async_trait]
impl MigratorTrait for Migrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![
            Box::new(m20220101_000001_users::Migration),
            Box::new(m20261003_031319_add_profile_to_users::Migration),
            Box::new(m20261003_031327_modules::Migration),
            Box::new(m20261003_032049_tables::Migration),
            Box::new(m20261003_032153_columns::Migration),
            Box::new(m20261003_032256_table_rights::Migration),
            Box::new(m20261003_032356_module_rights::Migration),
            Box::new(m20261003_032457_record_changes::Migration),
            Box::new(m20261003_032601_uploads::Migration),
            Box::new(m20261003_032711_imports::Migration),
            Box::new(m20261003_032814_import_columns::Migration),
            Box::new(m20261003_032920_added_records::Migration),
            Box::new(m20261003_033028_import_progresses::Migration),
            Box::new(m20261003_050017_add_phase_to_import_progresses::Migration),
            Box::new(m20261003_053954_rows_to_fix::Migration),
            Box::new(m20261003_084534_row_comments::Migration),
            // inject-above (do not remove this comment)
        ]
    }
}
