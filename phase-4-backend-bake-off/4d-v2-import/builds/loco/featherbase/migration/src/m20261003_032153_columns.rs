use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "columns",
            &[
                ("id", ColType::PkAuto),
                ("position", ColType::BigInteger),
                ("name", ColType::String),
                ("col_type", ColType::String),
                ("required", ColType::Boolean),
                ("is_unique", ColType::Boolean),
                ("default_value", ColType::JsonBinaryNull),
                ("options", ColType::JsonBinaryNull),
                ("link_to_table_id", ColType::BigIntegerNull),
                ("decimal_places", ColType::BigIntegerNull),
                ("currency", ColType::StringNull),
                ("date_order", ColType::StringNull),
                ("time_shown_to", ColType::StringNull),
            ],
            &[("table", "")],
        )
        .await
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        drop_table(m, "columns").await
    }
}
