//! The import job: runs one import line to the end (see
//! `models::spreadsheet_import::run`). Args carry the line's id only; the
//! job re-reads everything, so it never acts on a stale snapshot.

use loco_rs::prelude::*;
use serde::{Deserialize, Serialize};

use crate::models::spreadsheet_import;

pub struct Worker {
    pub ctx: AppContext,
}

#[derive(Deserialize, Debug, Serialize)]
pub struct WorkerArgs {
    pub import_id: i64,
}

#[async_trait]
impl BackgroundWorker<WorkerArgs> for Worker {
    fn build(ctx: &AppContext) -> Self {
        Self { ctx: ctx.clone() }
    }

    fn class_name() -> String {
        "Import".to_string()
    }

    async fn perform(&self, args: WorkerArgs) -> Result<()> {
        spreadsheet_import::run(&self.ctx, args.import_id).await
    }
}
