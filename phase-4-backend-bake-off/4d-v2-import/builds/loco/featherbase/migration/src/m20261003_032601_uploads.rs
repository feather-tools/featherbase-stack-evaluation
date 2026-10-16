use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "uploads",
            &[
                ("id", ColType::PkAuto),
                ("pid", ColType::Uuid),
                ("file_name", ColType::String),
                ("byte_size", ColType::BigInteger),
                ("storage_key", ColType::String),
            ],
            &[("user", "")],
        )
        .await
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        drop_table(m, "uploads").await
    }
}
