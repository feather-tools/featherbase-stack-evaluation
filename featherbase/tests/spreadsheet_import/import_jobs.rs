//! VERIFY-3 K22, K23, K24: the import job's attempt guard, waiting without
//! holding a worker, and Run again's Queued sequence.

use featherbase::{
    app::App,
    dtos::imports::{DestinationChoice, ImportChoices},
    models::spreadsheet_import::run::{self, Waiting, LOCK_NEW_TABLE_NAME, LOCK_TABLE},
};
use loco_rs::testing::prelude::*;
use sea_orm::{sqlx, ConnectionTrait, DatabaseBackend, Statement};
use serial_test::serial;

use super::existing::{self, into};
use crate::support::{self, workbooks};

async fn scalar(ctx: &loco_rs::app::AppContext, q: &str) -> Option<i64> {
    ctx.db
        .query_one_raw(Statement::from_string(DatabaseBackend::Postgres, q.to_string()))
        .await
        .unwrap()
        .and_then(|r| r.try_get_by_index::<Option<i64>>(0).ok().flatten())
}

async fn sql(ctx: &loco_rs::app::AppContext, q: &str) {
    ctx.db.execute_raw(Statement::from_string(DatabaseBackend::Postgres, q.to_string())).await.unwrap();
}

async fn until(ctx: &loco_rs::app::AppContext, q: &str) {
    for _ in 0..100 {
        if scalar(ctx, q).await.unwrap_or(0) > 0 {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    panic!("never: {q}");
}

/// K22/K24 X4: an attempt that someone else's Run again superseded while it
/// ran gives up quietly: it commits nothing and leaves the new attempt's
/// line alone.
#[tokio::test]
#[serial]
async fn a_superseded_attempt_gives_up_quietly() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(3)).await.unwrap();
        let choices = ImportChoices { module_id: Some(1), destination: Some(DestinationChoice::New), ..Default::default() };
        // Hold the new table's name, so the job waits after claiming the line.
        let mut name_lock = ctx.db.get_postgres_connection_pool().acquire().await.unwrap();
        sqlx::query("SELECT pg_advisory_lock($1, hashtext('1:suppliers'))").bind(LOCK_NEW_TABLE_NAME).execute(&mut *name_lock).await.unwrap();
        let starting = support::start(&request, &auth, &up.id, &choices, &[]);
        let meddling = async {
            until(&ctx, "SELECT count(*) FROM imports WHERE claimed_at IS NOT NULL").await;
            let id = scalar(&ctx, "SELECT max(id) FROM imports").await.unwrap();
            // Block the job right after it says "importing".
            let mut progress = ctx.db.get_postgres_connection_pool().acquire().await.unwrap();
            sqlx::query("BEGIN").execute(&mut *progress).await.unwrap();
            sqlx::query("SELECT 1 FROM import_progresses WHERE import_id = $1 FOR UPDATE").bind(id).execute(&mut *progress).await.unwrap();
            sqlx::query("SELECT pg_advisory_unlock_all()").execute(&mut *name_lock).await.unwrap();
            until(&ctx, &format!("SELECT count(*) FROM imports WHERE id = {id} AND status = 'importing'")).await;
            tokio::time::sleep(std::time::Duration::from_millis(300)).await;
            // Meanwhile the line was found dead and run again: a new attempt.
            sql(&ctx, &format!("UPDATE imports SET claimed_at = claimed_at + interval '1 minute' WHERE id = {id}")).await;
            sqlx::query("COMMIT").execute(&mut *progress).await.unwrap();
            id
        };
        let (_, id) = tokio::join!(starting, meddling);
        assert_eq!(scalar(&ctx, "SELECT count(*) FROM tables").await, Some(0), "the stale attempt committed nothing");
        // The stale attempt wrote nothing on the line (no "done", no "The
        // import line changed while it ran."). The pretend new attempt has
        // no worker, so reading the line judges it dead, as it would be.
        let line = support::line(&request, &auth, id).await;
        assert_ne!(line.status, "done");
        assert_eq!(line.stopped_because.as_deref(), Some(run::STOPPED_BY_CRASH));
    })
    .await;
}

/// K23: an import whose table another import holds doesn't wait inside a
/// worker; it gives the worker back and is queued again a moment later.
#[tokio::test]
#[serial]
async fn an_import_waiting_for_its_table_gives_its_worker_back() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        loco_rs::bgworker::pg::initialize_database(ctx.db.get_postgres_connection_pool()).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let (_, line) = existing::import(&request, &auth, "prices.xlsx", existing::price_list(&[("P-101", Some(9.0))]), &into(table, vec![])).await;
        sql(&ctx, &format!("UPDATE imports SET status = 'queued', claimed_at = NULL WHERE id = {}", line.id)).await;
        let mut other = ctx.db.get_postgres_connection_pool().acquire().await.unwrap();
        sqlx::query("SELECT pg_advisory_lock($1, $2)").bind(LOCK_TABLE).bind(i32::try_from(table).unwrap()).execute(&mut *other).await.unwrap();
        let started = std::time::Instant::now();
        run::run_with(&ctx, line.id, Waiting::GiveWorkerBack).await.unwrap();
        assert!(started.elapsed() < std::time::Duration::from_secs(2), "didn't wait in the worker");
        let waiting = support::line(&request, &auth, line.id).await;
        assert_eq!((waiting.status.as_str(), waiting.progress_text.as_deref()), ("queued", Some("Queued")));
        let later = scalar(&ctx, "SELECT count(*) FROM pg_loco_queue WHERE run_at > now()").await;
        assert_eq!(later, Some(1), "queued again for a moment later");
        sqlx::query("SELECT pg_advisory_unlock_all()").execute(&mut *other).await.unwrap();
        run::run_with(&ctx, line.id, Waiting::GiveWorkerBack).await.unwrap();
        assert_eq!(support::line(&request, &auth, line.id).await.status, "done");
    })
    .await;
}
