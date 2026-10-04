use featherbase::{app::App, dtos::imports::ImportLineView};
use loco_rs::testing::prelude::*;
use sea_orm::{ConnectionTrait, DatabaseBackend, Statement};
use serial_test::serial;

use super::existing::{self, mode, Auth};
use crate::support::{self, workbooks};

pub async fn history(request: &loco_rs::TestServer, auth: &Auth, table: i64) -> Vec<ImportLineView> {
    let response = request
        .get(&format!("/api/tables/{table}/imports"))
        .add_header(auth.0.clone(), auth.1.clone())
        .await;
    assert_eq!(response.status_code(), 200, "{}", response.text());
    response.json()
}

pub async fn all_imports(request: &loco_rs::TestServer, auth: &Auth) -> (u16, Option<Vec<ImportLineView>>) {
    let response = request.get("/api/imports").add_header(auth.0.clone(), auth.1.clone()).await;
    let status = response.status_code().as_u16();
    (status, (status == 200).then(|| response.json()))
}

async fn sql(ctx: &loco_rs::app::AppContext, sql: &str) {
    ctx.db.execute_raw(Statement::from_string(DatabaseBackend::Postgres, sql.to_string())).await.unwrap();
}

/// Scenario: A table's import history
#[tokio::test]
#[serial]
async fn a_tables_import_history() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::suppliers(&request, &auth).await;
        let more = workbooks::table(&["Supplier Name", "Code"], vec![vec![workbooks::t("Deccan"), workbooks::t("SUP-004")]]);
        existing::import(&request, &auth, "more.xlsx", more, &mode(table, "add")).await;
        let lines = history(&request, &auth, table).await;
        let shown: Vec<(&str, &str, &str, &str)> = lines
            .iter()
            .map(|l| (l.file_name.as_str(), l.who.as_str(), l.summary.as_str(), l.status.as_str()))
            .collect();
        assert_eq!(shown, [("more.xlsx", "Siraj", "1 added", "done"), ("suppliers.xlsx", "Siraj", "3 added", "done")], "newest first");
        assert!(lines.iter().all(|l| !l.when.is_empty()));
    })
    .await;
}

/// Scenario: Download the original file
#[tokio::test]
#[serial]
async fn download_the_original_file() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let bytes = workbooks::suppliers(5);
        let table = existing::new_table(&request, &auth, "suppliers.xlsx", bytes.clone(), vec![]).await;
        let line = &history(&request, &auth, table).await[0];
        assert!(line.can_download);
        let response = request
            .get(&format!("/api/imports/{}/original", line.id))
            .add_header(auth.0.clone(), auth.1.clone())
            .await;
        assert_eq!(response.status_code(), 200);
        assert_eq!(response.as_bytes().to_vec(), bytes, "exactly as uploaded");
        assert!(response.header("content-disposition").to_str().unwrap().contains("suppliers.xlsx"));
    })
    .await;
}

async fn sam_sees(request: &loco_rs::TestServer, ctx: &loco_rs::app::AppContext, add: bool) {
    let auth = support::siraj(request).await;
    let table = existing::suppliers(request, &auth).await;
    support::grant(ctx, table, 3, add, false, false).await;
    let sam = support::sign_in(request, "sam@example.com").await;
    let lines = history(request, &sam, table).await;
    assert_eq!(lines.len(), 1, "Sam sees the history lines");
    assert!(!lines[0].can_download);
    let response = request
        .get(&format!("/api/imports/{}/original", lines[0].id))
        .add_header(sam.0.clone(), sam.1.clone())
        .await;
    assert_eq!(response.status_code(), 403);
}

/// Scenario: A viewer can't download the file
#[tokio::test]
#[serial]
async fn a_viewer_cant_download_the_file() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        sam_sees(&request, &ctx, false).await;
    })
    .await;
}

/// Scenario: Adding isn't enough to download
#[tokio::test]
#[serial]
async fn adding_isnt_enough_to_download() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        sam_sees(&request, &ctx, true).await;
    })
    .await;
}

/// Scenario: The app's Imports page is for admins
#[tokio::test]
#[serial]
async fn the_apps_imports_page_is_for_admins() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        existing::suppliers(&request, &auth).await;
        let sam = support::sign_in(&request, "sam@example.com").await;
        assert_eq!(all_imports(&request, &sam).await.0, 403);
        let (status, lines) = all_imports(&request, &auth).await;
        assert_eq!((status, lines.unwrap().len()), (200, 1));
    })
    .await;
}

/// Scenario: An undone import in the history; A line from an earlier year
#[tokio::test]
#[serial]
async fn an_undone_import_in_the_history() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::suppliers(&request, &auth).await;
        let line = history(&request, &auth, table).await[0].id;
        let this_year = chrono::Datelike::year(&chrono::Utc::now());
        // 10:42 in India is 05:12 UTC.
        sql(&ctx, &format!("UPDATE imports SET status = 'undone', undone_by = 1, undone_at = '{this_year}-10-01 05:12:00+00' WHERE id = {line}")).await;
        let shown = history(&request, &auth, table).await[0].undone_text.clone();
        assert_eq!(shown.as_deref(), Some("Undone by Siraj, 1 Oct 10:42"));
        sql(&ctx, &format!("UPDATE imports SET undone_at = '{}-10-01 05:12:00+00' WHERE id = {line}", this_year - 1)).await;
        let shown = history(&request, &auth, table).await[0].undone_text.clone();
        assert_eq!(shown, Some(format!("Undone by Siraj, 1 Oct {} 10:42", this_year - 1)));
    })
    .await;
}

/// Scenario: A removed table's imports; A restored table's imports
#[tokio::test]
#[serial]
async fn a_removed_and_restored_tables_imports() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = crate::rows_to_fix::suppliers_with_problems();
        let table = crate::rows_to_fix::import(&request, &auth, "suppliers.xlsx", bytes, columns).await.table_id.unwrap();
        let removed = request.delete(&format!("/api/tables/{table}")).add_header(auth.0.clone(), auth.1.clone()).await;
        assert_eq!(removed.status_code(), 200, "{}", removed.text());
        let lines = all_imports(&request, &auth).await.1.unwrap();
        assert_eq!((lines[0].table_name.as_str(), lines[0].table_removed), ("Suppliers", true));
        let restored = request.post(&format!("/api/tables/{table}/restore")).add_header(auth.0.clone(), auth.1.clone()).await;
        assert_eq!(restored.status_code(), 200, "{}", restored.text());
        let lines = all_imports(&request, &auth).await.1.unwrap();
        assert!(!lines[0].table_removed);
        let view = crate::rows_to_fix::list(&request, &auth, table, "").await;
        assert_eq!(view.open_count, 3, "its Rows to fix are back");
    })
    .await;
}
