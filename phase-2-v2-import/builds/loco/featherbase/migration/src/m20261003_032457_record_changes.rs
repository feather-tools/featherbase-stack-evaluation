use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "record_changes",
            &[
                ("id", ColType::PkAuto),
                ("record_id", ColType::BigInteger),
                ("version", ColType::BigInteger),
                ("kind", ColType::String),
                ("changes", ColType::JsonBinary),
                ("note", ColType::StringNull),
            ],
            &[("table", ""), ("user", "changed_by")],
        )
        .await
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        drop_table(m, "record_changes").await
    }
}
