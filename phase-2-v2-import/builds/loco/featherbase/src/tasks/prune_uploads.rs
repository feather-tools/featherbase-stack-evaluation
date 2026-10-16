//! Removes uploads older than a day. An import copies its file to its own
//! storage key when it starts, so an upload is only needed while reviewing.
//! Runs on Loco's scheduler (`scheduler:` in config/<env>.yaml).

use std::path::PathBuf;

use loco_rs::prelude::*;
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter};

use crate::models::_entities::uploads;

pub struct PruneUploads;

#[async_trait]
impl Task for PruneUploads {
    fn task(&self) -> TaskInfo {
        TaskInfo {
            name: "prune_uploads".to_string(),
            detail: "Remove uploads older than a day (imports keep their own copy)".to_string(),
        }
    }

    async fn run(&self, ctx: &AppContext, _vars: &task::Vars) -> Result<()> {
        let cutoff = chrono::Utc::now() - chrono::Duration::days(1);
        let old = uploads::Entity::find()
            .filter(uploads::Column::CreatedAt.lt(cutoff))
            .all(&ctx.db)
            .await?;
        for upload in &old {
            // A file already gone is fine: the row still goes.
            let _ = ctx
                .storage
                .delete(&PathBuf::from(&upload.storage_key))
                .await;
            uploads::Entity::delete_by_id(upload.id)
                .exec(&ctx.db)
                .await?;
        }
        tracing::info!(removed = old.len(), "pruned uploads");
        Ok(())
    }
}
