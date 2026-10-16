use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "imports",
            &[
                ("id", ColType::PkAuto),
                ("destination", ColType::String),
                ("table_name", ColType::String),
                ("created_table", ColType::Boolean),
                ("original_key", ColType::String),
                ("file_name", ColType::String),
                ("sheet", ColType::StringNull),
                ("header_row", ColType::BigIntegerNull),
                ("mode", ColType::StringNull),
                ("match_column_id", ColType::BigIntegerNull),
                ("automations_off", ColType::BooleanWithDefault(false)),
                ("added", ColType::BigIntegerWithDefault(0)),
                ("updated", ColType::BigIntegerWithDefault(0)),
                ("unchanged", ColType::BigIntegerWithDefault(0)),
                ("sent_to_fix", ColType::BigIntegerWithDefault(0)),
                ("more_to_fix", ColType::BigIntegerWithDefault(0)),
                ("status", ColType::String),
                ("stopped_because", ColType::StringNull),
                ("undone_at", ColType::TimestampWithTimeZoneNull),
                ("claimed_at", ColType::TimestampWithTimeZoneNull),
                ("previewed_to_fix_rows", ColType::JsonBinary),
                ("total_rows", ColType::BigInteger),
            ],
            &[
                ("table?", ""),
                ("module?", ""),
                ("user", "created_by"),
                ("user?", "undone_by"),
            ],
        )
        .await
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        drop_table(m, "imports").await
    }
}
