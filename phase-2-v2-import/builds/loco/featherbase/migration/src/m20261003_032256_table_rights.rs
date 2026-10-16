use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "table_rights",
            &[
                ("id", ColType::PkAuto),
                ("can_view", ColType::Boolean),
                ("can_add", ColType::Boolean),
                ("can_edit", ColType::Boolean),
                ("can_change_columns", ColType::Boolean),
                ("is_owner", ColType::Boolean),
            ],
            &[("table", ""), ("user", "")],
        )
        .await
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        drop_table(m, "table_rights").await
    }
}
