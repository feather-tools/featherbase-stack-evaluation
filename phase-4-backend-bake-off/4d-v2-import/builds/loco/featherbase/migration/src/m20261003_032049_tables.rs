use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "tables",
            &[
                ("id", ColType::PkAuto),
                ("name", ColType::String),
                ("key_column_id", ColType::BigIntegerNull),
                ("display_column_id", ColType::BigIntegerNull),
                ("design_version", ColType::BigIntegerWithDefault(1)),
                ("deleted_at", ColType::TimestampWithTimeZoneNull),
            ],
            &[
                ("module", ""),
                ("user?", "owner_id"),
                ("user?", "deleted_by"),
            ],
        )
        .await?;
        // A module can't hold two live tables whose names differ only in letter
        // case; trashed tables don't count. The runtime tables themselves live
        // in the `data` schema (t_<id>), apart from these fixed tables.
        m.get_connection()
            .execute_unprepared(
                "CREATE UNIQUE INDEX tables_module_name_live ON tables (module_id, lower(name)) WHERE deleted_at IS NULL;
                 DROP SCHEMA IF EXISTS data CASCADE;
                 CREATE SCHEMA data;",
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        drop_table(m, "tables").await
    }
}
