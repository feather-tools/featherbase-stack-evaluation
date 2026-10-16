use loco_rs::schema::*;
use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, m: &SchemaManager) -> Result<(), DbErr> {
        create_table(
            m,
            "row_comments",
            &[("id", ColType::PkAuto), ("text", ColType::Text)],
            &[("user", "")],
        )
        .await?;
        // Loco's reference helper would pluralise rows_to_fix; the foreign
        // key to a waiting row is written out.
        m.get_connection()
            .execute_unprepared(
                "ALTER TABLE row_comments ADD COLUMN rows_to_fix_id bigint NOT NULL REFERENCES rows_to_fix (id) ON DELETE CASCADE;
                 CREATE INDEX row_comments_row ON row_comments (rows_to_fix_id);",
            )
            .await?;
        Ok(())
    }

    async fn down(&self, m: &SchemaManager) -> Result<(), DbErr> {
        drop_table(m, "row_comments").await
    }
}
