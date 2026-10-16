use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "import_columns",
            &[
                ("id", ColType::PkAuto),
                ("position", ColType::BigInteger),
                ("header", ColType::String),
                ("action", ColType::String),
                ("column_id", ColType::BigIntegerNull),
                ("name", ColType::StringNull),
                ("col_type", ColType::StringNull),
                ("required", ColType::Boolean),
                ("is_unique", ColType::Boolean),
                ("is_key", ColType::Boolean),
                ("is_display", ColType::Boolean),
                ("link_to_table_id", ColType::BigIntegerNull),
                ("decimal_places", ColType::BigIntegerNull),
                ("currency", ColType::StringNull),
                ("date_order", ColType::StringNull),
                ("time_zone", ColType::StringNull),
                ("time_shown_to", ColType::StringNull),
                ("phone_country", ColType::StringNull),
                ("percent_reading", ColType::StringNull),
                ("kept_as_written", ColType::JsonBinary),
                ("options", ColType::JsonBinaryNull),
            ],
            &[("import", "")],
        )
        .await
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        drop_table(m, "import_columns").await
    }
}
