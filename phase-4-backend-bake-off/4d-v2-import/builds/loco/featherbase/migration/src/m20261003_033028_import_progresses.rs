use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "import_progresses",
            &[
                ("id", ColType::PkAuto),
                ("done_rows", ColType::BigInteger),
                ("total_rows", ColType::BigInteger),
            ],
            &[("import", "")],
        )
        .await
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        drop_table(m, "import_progresses").await
    }
}
