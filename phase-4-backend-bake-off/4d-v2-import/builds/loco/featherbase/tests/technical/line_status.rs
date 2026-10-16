//! VERIFY-1 K8: a line the worker has claimed but is still reading says
//! "Reading the file…", not "Queued"; one waiting behind another import into
//! the same table says "Queued".

use featherbase::{
    app::App,
    dtos::imports::ImportLineView,
    models::{
        _entities::{import_progresses, imports},
        spreadsheet_import::run::LOCK_IMPORT,
    },
};
use loco_rs::testing::prelude::*;
use sea_orm::{sqlx, ActiveModelTrait, ActiveValue::Set};
use serial_test::serial;

use crate::support;

async fn claimed_line(db: &sea_orm::DatabaseConnection, phase: &str) -> i64 {
    let line = imports::ActiveModel {
        destination: Set("new".into()),
        table_name: Set("Suppliers".into()),
        created_table: Set(true),
        original_key: Set("imports/x/original".into()),
        file_name: Set("suppliers.xlsx".into()),
        status: Set("queued".into()),
        created_by: Set(1),
        previewed_to_fix_rows: Set(serde_json::json!([])),
        total_rows: Set(40),
        claimed_at: Set(Some(chrono::Utc::now().into())),
        ..Default::default()
    }
    .insert(db)
    .await
    .unwrap();
    import_progresses::ActiveModel {
        import_id: Set(line.id),
        done_rows: Set(0),
        total_rows: Set(40),
        phase: Set(Some(phase.into())),
        ..Default::default()
    }
    .insert(db)
    .await
    .unwrap();
    line.id
}

#[tokio::test]
#[serial]
async fn a_claimed_line_says_what_its_worker_is_doing() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        for (phase, text) in [("reading", "Reading the file…"), ("waiting", "Queued")] {
            let id = claimed_line(&ctx.db, phase).await;
            // A live worker holds the import's session lock.
            let mut worker = ctx
                .db
                .get_postgres_connection_pool()
                .acquire()
                .await
                .unwrap();
            sqlx::query("SELECT pg_advisory_lock($1, $2)")
                .bind(LOCK_IMPORT)
                .bind(i32::try_from(id).unwrap())
                .execute(&mut *worker)
                .await
                .unwrap();
            let line: ImportLineView = request
                .get(&format!("/api/imports/{id}"))
                .add_header(auth.0.clone(), auth.1.clone())
                .await
                .json();
            assert_eq!(line.status, "queued");
            assert_eq!(line.progress_text.as_deref(), Some(text));
            sqlx::query("SELECT pg_advisory_unlock_all()")
                .execute(&mut *worker)
                .await
                .unwrap();
        }
    })
    .await;
}
