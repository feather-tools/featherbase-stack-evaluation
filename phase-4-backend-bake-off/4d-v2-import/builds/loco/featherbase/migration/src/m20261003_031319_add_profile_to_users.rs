use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        add_column(m, "users", "is_admin", ColType::BooleanWithDefault(false)).await?;
        add_column(m, "users", "time_zone", ColType::StringNull).await?;
        add_column(m, "users", "date_order", ColType::StringNull).await?;
        add_column(m, "users", "country", ColType::StringNull).await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        remove_column(m, "users", "is_admin").await?;
        remove_column(m, "users", "time_zone").await?;
        remove_column(m, "users", "date_order").await?;
        remove_column(m, "users", "country").await?;
        Ok(())
    }
}
