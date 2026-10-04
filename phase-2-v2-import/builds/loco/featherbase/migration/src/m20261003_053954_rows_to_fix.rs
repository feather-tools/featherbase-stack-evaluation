use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "rows_to_fix",
            &[
                ("id", ColType::PkAuto),
                ("row_number", ColType::BigInteger),
                ("original_cells", ColType::JsonBinary),
                ("current_cells", ColType::JsonBinary),
                ("action", ColType::String),
                ("matched_record_id", ColType::BigIntegerNull),
                ("problems", ColType::JsonBinary),
                ("status", ColType::String),
                ("record_id", ColType::BigIntegerNull),
                ("discarded_reason", ColType::StringNull),
                ("version", ColType::BigIntegerWithDefault(1)),
                ("fits_now", ColType::BooleanWithDefault(false)),
            ],
            &[
                ("table", ""),
                ("import", ""),
                ("user?", "assigned_to"),
                ("user?", "updated_by"),
            ],
        )
        .await?;
        m.get_connection()
            .execute_unprepared(
                // Loco's helper pluralises table names; the domain calls it
                // "rows to fix".
                "ALTER TABLE rows_to_fixes RENAME TO rows_to_fix;
                 CREATE INDEX rows_to_fix_table_status ON rows_to_fix (table_id, status);",
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        m.get_connection()
            .execute_unprepared("DROP TABLE rows_to_fix")
            .await?;
        Ok(())
    }
}
