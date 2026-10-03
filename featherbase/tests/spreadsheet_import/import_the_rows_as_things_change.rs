//! Import the rows (task 7.2): the table changing under an import, two
//! imports at once, size, crashes and Run again.

use featherbase::{
    app::App,
    dtos::imports::{DestinationChoice, ImportChoices, MappedColumn},
    models::spreadsheet_import::run::LOCK_TABLE,
};
use loco_rs::testing::prelude::*;
use sea_orm::{sqlx, ConnectionTrait, DatabaseBackend, Statement};
use serial_test::serial;
use serde_json::json;

use super::{
    existing::{self, into, mode, Auth},
    see_past_imports::history,
};
use crate::support::{
    self,
    workbooks::{self, t, C},
};

async fn sql(ctx: &loco_rs::app::AppContext, q: &str) {
    ctx.db.execute_raw(Statement::from_string(DatabaseBackend::Postgres, q.to_string())).await.unwrap();
}

async fn scalar(ctx: &loco_rs::app::AppContext, q: &str) -> i64 {
    ctx.db
        .query_one_raw(Statement::from_string(DatabaseBackend::Postgres, q.to_string()))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index::<i64>(0)
        .unwrap()
}

async fn start_with(request: &loco_rs::TestServer, auth: &Auth, upload: &str, choices: &ImportChoices, mapped: Vec<MappedColumn>) -> (u16, serde_json::Value) {
    let response = request
        .post("/api/imports")
        .add_header(auth.0.clone(), auth.1.clone())
        .json(&json!({ "upload": upload, "choices": choices, "browser": { "time_zone": support::INDIA }, "previewed_to_fix_rows": [], "mapped": mapped }))
        .await;
    (response.status_code().as_u16(), response.json())
}

async fn add_column(request: &loco_rs::TestServer, auth: &Auth, table: i64, name: &str) -> (u16, String) {
    let response = request
        .post(&format!("/api/tables/{table}/columns"))
        .add_header(auth.0.clone(), auth.1.clone())
        .json(&json!({ "name": name, "col_type": "Text" }))
        .await;
    (response.status_code().as_u16(), support::error_text(&response.text()))
}

async fn run_again(request: &loco_rs::TestServer, auth: &Auth, line: i64) -> (u16, serde_json::Value) {
    let response = request
        .post(&format!("/api/imports/{line}/run-again"))
        .add_header(auth.0.clone(), auth.1.clone())
        .await;
    (response.status_code().as_u16(), response.json())
}

/// Forces the next imports to fail after the given row (a test hook).
fn fail_after(row: Option<u32>) {
    // SAFETY: the tests in this binary run one at a time (serial).
    unsafe {
        match row {
            Some(n) => std::env::set_var("FAIL_IMPORT_AFTER_ROW", n.to_string()),
            None => std::env::remove_var("FAIL_IMPORT_AFTER_ROW"),
        }
    }
}

/// Scenario: The table changed after the preview
#[tokio::test]
#[serial]
async fn the_table_changed_after_the_preview() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::vendors(&request, &auth).await;
        let file = workbooks::table(
            &["Name", "Email"],
            vec![vec![t("V1"), t("v1@x.in")], vec![t("V2"), C::Blank], vec![t("V3"), t("v3@x.in")], vec![t("V4"), C::Blank]],
        );
        let choices = mode(table, "add");
        let (upload, review) = existing::review(&request, &auth, "vendors.xlsx", file, &choices).await;
        assert_eq!(review.preview.counts_text, "4 will be added");
        let email = existing::column(&review, "Email");
        let changed = request
            .patch(&format!("/api/tables/{table}/columns/{email}"))
            .add_header(auth.0.clone(), auth.1.clone())
            .json(&json!({ "required": true }))
            .await;
        assert_eq!(changed.status_code(), 200, "{}", changed.text());
        let line = support::start(&request, &auth, &upload, &choices, &review.preview.to_fix_rows).await.unwrap();
        assert_eq!(line.summary, "2 added · 2 sent to Rows to fix");
        assert_eq!(
            line.more_to_fix_text.as_deref(),
            Some("2 more rows went to Rows to fix because the table changed after the preview")
        );
    })
    .await;
}

/// Scenario: A mapped column is gone
#[tokio::test]
#[serial]
async fn a_mapped_column_is_gone() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        assert_eq!(add_column(&request, &auth, table, "Notes").await.0, 200);
        let file = workbooks::table(&["Code", "Notes"], vec![vec![t("P-101"), t("cheap")]]);
        let choices = into(table, vec![]);
        let (upload, review) = existing::review(&request, &auth, "notes.xlsx", file, &choices).await;
        let notes = existing::column(&review, "Notes");
        assert_eq!(review.columns[1].maps_to, Some(notes));
        let mapped: Vec<MappedColumn> = review
            .columns
            .iter()
            .filter_map(|c| c.maps_to.map(|id| MappedColumn { column_id: id, name: c.name.clone() }))
            .collect();
        let removed = request
            .delete(&format!("/api/tables/{table}/columns/{notes}"))
            .add_header(auth.0.clone(), auth.1.clone())
            .await;
        assert_eq!(removed.status_code(), 200, "{}", removed.text());
        let (status, body) = start_with(&request, &auth, &upload, &choices, mapped).await;
        assert_eq!((status, body["description"].as_str()), (400, Some("Notes no longer exists in Products; start a new import.")));
    })
    .await;
}

/// Scenario: Someone took the name first
#[tokio::test]
#[serial]
async fn someone_took_the_name_first() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(5)).await.unwrap();
        let choices = ImportChoices { module_id: Some(1), destination: Some(DestinationChoice::New), ..Default::default() };
        let line = support::start(&request, &auth, &up.id, &choices, &[]).await.unwrap();
        // My import was queued when the other person's created "Suppliers":
        // replay my job with the name now taken.
        sql(&ctx, &format!("UPDATE imports SET status = 'queued', claimed_at = NULL, table_id = NULL WHERE id = {}", line.id)).await;
        featherbase::models::spreadsheet_import::run(&ctx, line.id).await.unwrap();
        let mine = support::line(&request, &auth, line.id).await;
        assert_eq!(mine.status, "interrupted");
        assert_eq!(mine.stopped_because.as_deref(), Some("Purchasing already has a table called Suppliers."));
        assert_eq!(mine.import_into.as_ref().map(|t| t.name.as_str()), Some("Suppliers"));
    })
    .await;
}

/// Scenario: Waiting for another import
#[tokio::test]
#[serial]
async fn waiting_for_another_import() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let mut other = ctx.db.get_postgres_connection_pool().acquire().await.unwrap();
        sqlx::query("SELECT pg_advisory_lock($1, $2)").bind(LOCK_TABLE).bind(i32::try_from(table).unwrap()).execute(&mut *other).await.unwrap();
        let (upload, _) = existing::review(&request, &auth, "prices.xlsx", existing::price_list(&[("P-101", Some(9.0))]), &into(table, vec![])).await;
        let choices = into(table, vec![]);
        let starting = support::start(&request, &auth, &upload, &choices, &[]);
        let watching = async {
            tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
            let id = scalar(&ctx, "SELECT max(id) FROM imports").await;
            let waiting = support::line(&request, &auth, id).await;
            sqlx::query("SELECT pg_advisory_unlock_all()").execute(&mut *other).await.unwrap();
            waiting
        };
        let (started, waiting) = tokio::join!(starting, watching);
        assert_eq!((waiting.status.as_str(), waiting.progress_text.as_deref()), ("queued", Some("Queued")));
        assert_eq!(started.unwrap().summary, "1 updated", "then it runs");
    })
    .await;
}

/// Scenario: Changing the table during an import
#[tokio::test]
#[serial]
async fn changing_the_table_during_an_import() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        support::grant(&ctx, table, 3, true, true, true).await;
        let sam = support::sign_in(&request, "sam@example.com").await;
        let mut importer = ctx.db.get_postgres_connection_pool().acquire().await.unwrap();
        sqlx::query("SELECT pg_advisory_lock($1, $2)").bind(LOCK_TABLE).bind(i32::try_from(table).unwrap()).execute(&mut *importer).await.unwrap();
        let started = std::time::Instant::now();
        assert_eq!(add_column(&request, &sam, table, "Notes").await, (409, "An import into Products is running; try again in a moment.".to_string()));
        assert!(started.elapsed() < std::time::Duration::from_secs(2), "refused at once");
        sqlx::query("SELECT pg_advisory_unlock_all()").execute(&mut *importer).await.unwrap();
        assert_eq!(add_column(&request, &sam, table, "Notes").await.0, 200);
    })
    .await;
}

/// Scenario: A large file; Closing the browser
#[tokio::test]
#[serial]
async fn a_large_file() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(50_000)).await.unwrap();
        let choices = ImportChoices { module_id: Some(1), ..Default::default() };
        // Nobody polls the line (the browser was closed): the job runs anyway.
        let line = support::start(&request, &auth, &up.id, &choices, &[]).await.unwrap();
        assert_eq!(line.summary, "50,000 added");
        let table = line.table_id.unwrap();
        assert_eq!(scalar(&ctx, &format!("SELECT count(*) FROM data.t_{table}")).await, 50_000);
        assert_eq!(scalar(&ctx, &format!("SELECT done_rows FROM import_progresses WHERE import_id = {}", line.id)).await, 50_000);
        assert_eq!(history(&request, &auth, table).await[0].summary, "50,000 added", "the summary is in the history");
    })
    .await;
}

/// Scenario: An interrupted import; Run again
#[tokio::test]
#[serial]
async fn an_interrupted_import_runs_again() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let tables_before = scalar(&ctx, "SELECT count(*) FROM tables").await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(10_000)).await.unwrap();
        let choices = ImportChoices { module_id: Some(1), ..Default::default() };
        fail_after(Some(5_000));
        let line = support::start(&request, &auth, &up.id, &choices, &[]).await;
        fail_after(None);
        let line = line.unwrap();
        assert_eq!(line.status, "interrupted");
        assert!(line.can_run_again);
        assert_eq!(scalar(&ctx, "SELECT count(*) FROM tables").await, tables_before, "no table");
        assert_eq!(scalar(&ctx, "SELECT count(*) FROM rows_to_fix").await, 0);
        assert_eq!(scalar(&ctx, &format!("SELECT count(*) FROM added_records WHERE import_id = {}", line.id)).await, 0);

        let (status, again) = run_again(&request, &auth, line.id).await;
        assert_eq!(status, 200, "{again}");
        assert_eq!((again["status"].as_str(), again["summary"].as_str()), (Some("done"), Some("10,000 added")));
        assert_eq!(again["can_run_again"], false);
        let (status, _) = run_again(&request, &auth, line.id).await;
        assert_eq!(status, 409, "a second Run again makes no second job");
        assert_eq!(scalar(&ctx, "SELECT count(*) FROM tables").await, tables_before + 1);
    })
    .await;
}

/// Scenario: Run again after a column is gone
#[tokio::test]
#[serial]
async fn run_again_after_a_column_is_gone() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        add_column(&request, &auth, table, "Notes").await;
        let file = workbooks::table(&["Code", "Notes"], vec![vec![t("P-101"), t("cheap")]]);
        let choices = into(table, vec![]);
        let (upload, review) = existing::review(&request, &auth, "notes.xlsx", file, &choices).await;
        fail_after(Some(1));
        let line = support::start(&request, &auth, &upload, &choices, &review.preview.to_fix_rows).await;
        fail_after(None);
        let line = line.unwrap();
        assert_eq!(line.status, "interrupted");
        let notes = existing::column(&review, "Notes");
        request.delete(&format!("/api/tables/{table}/columns/{notes}")).add_header(auth.0.clone(), auth.1.clone()).await;
        let (status, body) = run_again(&request, &auth, line.id).await;
        assert_eq!((status, body["description"].as_str()), (400, Some("Notes no longer exists in Products; start a new import.")));
        assert_eq!(support::line(&request, &auth, line.id).await.status, "interrupted", "it doesn't start");
    })
    .await;
}

/// VERIFY-1 S18: the job re-checks the importer's rights.
#[tokio::test]
#[serial]
async fn the_job_rechecks_my_rights() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let siraj = support::siraj(&request).await;
        let table = existing::products(&request, &siraj).await;
        support::grant(&ctx, table, 3, true, false, false).await;
        let sam = support::sign_in(&request, "sam@example.com").await;
        let file = existing::price_list(&[("Q-1", Some(1.0))]);
        let (upload, review) = existing::review(&request, &sam, "new.xlsx", file, &into(table, vec![])).await;
        fail_after(Some(1));
        let line = support::start(&request, &sam, &upload, &into(table, vec![]), &review.preview.to_fix_rows).await;
        fail_after(None);
        let line = line.unwrap();
        sql(&ctx, &format!("UPDATE table_rights SET can_add = false WHERE table_id = {table} AND user_id = 3")).await;
        let (status, again) = run_again(&request, &sam, line.id).await;
        assert_eq!(status, 200, "{again}");
        assert_eq!(again["status"], "interrupted");
        assert_eq!(again["stopped_because"], "You can no longer add records to Products.");
    })
    .await;
}

/// Scenario: Someone took the name first — "Import into Suppliers" starts
/// from the same file, into that table.
#[tokio::test]
#[serial]
async fn import_into_the_table_that_took_the_name() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let bytes = workbooks::suppliers(5);
        let up = support::upload(&request, &auth, "suppliers.xlsx", bytes.clone()).await.unwrap();
        let choices = ImportChoices { module_id: Some(1), destination: Some(DestinationChoice::New), ..Default::default() };
        let line = support::start(&request, &auth, &up.id, &choices, &[]).await.unwrap();
        sql(&ctx, &format!("UPDATE imports SET status = 'queued', claimed_at = NULL, table_id = NULL WHERE id = {}", line.id)).await;
        featherbase::models::spreadsheet_import::run(&ctx, line.id).await.unwrap();
        let offer = support::line(&request, &auth, line.id).await.import_into.unwrap();
        let again: featherbase::dtos::imports::UploadView = request
            .post(&format!("/api/imports/{}/upload-again", line.id))
            .add_header(auth.0.clone(), auth.1.clone())
            .await
            .json();
        assert_eq!(again.file_name, "suppliers.xlsx");
        let (_, review) = existing::review_upload(&request, &auth, &again.id, &mode(offer.id, "add")).await;
        assert_eq!(review.destination.table.map(|t| t.name).as_deref(), Some("Suppliers"));
    })
    .await;
}

/// VERIFY-3 K24 (X2): the job re-checks the Edit right too.
#[tokio::test]
#[serial]
async fn the_job_rechecks_my_right_to_edit() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let siraj = support::siraj(&request).await;
        let table = existing::products(&request, &siraj).await;
        support::grant(&ctx, table, 3, false, true, false).await;
        let sam = support::sign_in(&request, "sam@example.com").await;
        let file = existing::price_list(&[("P-101", Some(1.0))]);
        let (upload, review) = existing::review(&request, &sam, "prices.xlsx", file, &into(table, vec![])).await;
        assert_eq!(review.mode.as_ref().unwrap().mode, "update");
        fail_after(Some(1));
        let line = support::start(&request, &sam, &upload, &into(table, vec![]), &review.preview.to_fix_rows).await;
        fail_after(None);
        let line = line.unwrap();
        sql(&ctx, &format!("UPDATE table_rights SET can_edit = false WHERE table_id = {table} AND user_id = 3")).await;
        let (status, again) = run_again(&request, &sam, line.id).await;
        assert_eq!(status, 200, "{again}");
        assert_eq!(again["stopped_because"], "You can no longer edit records in Products.");
    })
    .await;
}

/// Scenario: Run again — its line shows "Queued" until it starts, then
/// "Importing" ("<n> of <total> imported"), then "Done".
#[tokio::test]
#[serial]
async fn run_again_goes_queued_then_importing_then_done() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = existing::price_list(&[("P-101", Some(1.0))]);
        let (upload, review) = existing::review(&request, &auth, "prices.xlsx", file, &into(table, vec![])).await;
        fail_after(Some(1));
        let line = support::start(&request, &auth, &upload, &into(table, vec![]), &review.preview.to_fix_rows).await;
        fail_after(None);
        let id = line.unwrap().id;
        // Another import holds Products, and then the job's progress row.
        let mut other = ctx.db.get_postgres_connection_pool().acquire().await.unwrap();
        sqlx::query("SELECT pg_advisory_lock($1, $2)").bind(LOCK_TABLE).bind(i32::try_from(table).unwrap()).execute(&mut *other).await.unwrap();
        let again = run_again(&request, &auth, id);
        let watching = async {
            tokio::time::sleep(std::time::Duration::from_millis(800)).await;
            let queued = support::line(&request, &auth, id).await;
            let mut progress = ctx.db.get_postgres_connection_pool().acquire().await.unwrap();
            sqlx::query("BEGIN").execute(&mut *progress).await.unwrap();
            sqlx::query("SELECT 1 FROM import_progresses WHERE import_id = $1 FOR UPDATE").bind(id).execute(&mut *progress).await.unwrap();
            sqlx::query("SELECT pg_advisory_unlock_all()").execute(&mut *other).await.unwrap();
            tokio::time::sleep(std::time::Duration::from_millis(800)).await;
            let importing = support::line(&request, &auth, id).await;
            sqlx::query("COMMIT").execute(&mut *progress).await.unwrap();
            (queued, importing)
        };
        let ((status, done), (queued, importing)) = tokio::join!(again, watching);
        assert_eq!((queued.status.as_str(), queued.progress_text.as_deref()), ("queued", Some("Queued")));
        assert_eq!((importing.status.as_str(), importing.progress_text.as_deref()), ("importing", Some("0 of 1 imported")));
        assert_eq!((status, done["status"].as_str(), done["can_run_again"].as_bool()), (200, Some("done"), Some(false)));
    })
    .await;
}
