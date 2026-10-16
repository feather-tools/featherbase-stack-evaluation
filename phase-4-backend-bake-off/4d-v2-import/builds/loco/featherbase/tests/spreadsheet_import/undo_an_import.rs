use featherbase::{app::App, dtos::imports::ColumnChoice};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{
    existing::{self, mode, price_list, records, Auth},
    see_past_imports::history,
};
use crate::support::{
    self,
    workbooks::{self, t, C},
};

async fn warning(request: &loco_rs::TestServer, auth: &Auth, import: i64) -> serde_json::Value {
    let response = request
        .get(&format!("/api/imports/{import}/undo"))
        .add_header(auth.0.clone(), auth.1.clone())
        .await;
    assert_eq!(response.status_code(), 200, "{}", response.text());
    response.json()
}

async fn undo(request: &loco_rs::TestServer, auth: &Auth, import: i64) -> (u16, String) {
    let response = request
        .post(&format!("/api/imports/{import}/undo"))
        .add_header(auth.0.clone(), auth.1.clone())
        .await;
    (response.status_code().as_u16(), support::error_text(&response.text()))
}

fn sentences(w: &serde_json::Value) -> Vec<String> {
    w["sentences"].as_array().unwrap().iter().map(|s| s.as_str().unwrap().to_string()).collect()
}

async fn trashed(request: &loco_rs::TestServer, auth: &Auth) -> Vec<String> {
    let list: Vec<serde_json::Value> = request.get("/api/tables/trash").add_header(auth.0.clone(), auth.1.clone()).await.json();
    list.iter().map(|t| t["name"].as_str().unwrap().to_string()).collect()
}

/// "Suppliers" made by my import, with `n` rows SUP-1..SUP-n; returns the
/// table and the import.
async fn my_suppliers(request: &loco_rs::TestServer, auth: &Auth, n: u32) -> (i64, i64) {
    let rows = (1..=n).map(|i| vec![t(&format!("SUP-{i}")), t(&format!("S{i}"))]).collect();
    let key = ColumnChoice { position: 0, key: Some(true), ..Default::default() };
    let table = existing::new_table(request, auth, "suppliers.xlsx", workbooks::table(&["Code", "Name"], rows), vec![key]).await;
    let line = history(request, auth, table).await[0].id;
    (table, line)
}

/// `who` changes the Name of suppliers `from..=to` with an update import.
async fn changes(request: &loco_rs::TestServer, ctx: &loco_rs::app::AppContext, table: i64, user: i64, email: &str, from: u32, to: u32) {
    support::grant(ctx, table, user, false, true, false).await;
    let who = support::sign_in(request, email).await;
    let rows = (from..=to).map(|i| vec![t(&format!("SUP-{i}")), t(&format!("Changed {i}"))]).collect();
    existing::import(request, &who, "names.xlsx", workbooks::table(&["Code", "Name"], rows), &existing::into(table, vec![])).await;
}

/// Scenario: Undo a new table
#[tokio::test]
#[serial]
async fn undo_a_new_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (_, line) = my_suppliers(&request, &auth, 40).await;
        assert_eq!(sentences(&warning(&request, &auth, line).await), ["This removes Suppliers and its 40 rows."]);
        assert_eq!(undo(&request, &auth, line).await.0, 200);
        assert_eq!(trashed(&request, &auth).await, ["Suppliers"]);
        let line = support::line(&request, &auth, line).await;
        assert_eq!(line.status, "undone");
    })
    .await;
}

/// Scenario: Others have edited the new table
#[tokio::test]
#[serial]
async fn others_have_edited_the_new_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (table, line) = my_suppliers(&request, &auth, 10).await;
        changes(&request, &ctx, table, 3, "sam@example.com", 1, 3).await;
        assert_eq!(
            sentences(&warning(&request, &auth, line).await),
            ["This removes Suppliers and its 10 rows.", "Sam changed 3 rows since."]
        );
        assert_eq!(undo(&request, &auth, line).await.0, 200, "I can still confirm");
    })
    .await;
}

/// Scenario: Two people edited the rows; Three or more people edited the rows
#[tokio::test]
#[serial]
async fn several_people_edited_the_rows() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (table, line) = my_suppliers(&request, &auth, 10).await;
        changes(&request, &ctx, table, 3, "sam@example.com", 1, 3).await;
        changes(&request, &ctx, table, 2, "asha@example.com", 4, 5).await;
        assert_eq!(sentences(&warning(&request, &auth, line).await)[1], "Sam and Asha changed 5 rows since.");
        changes(&request, &ctx, table, 4, "ravi@example.com", 6, 7).await;
        assert_eq!(sentences(&warning(&request, &auth, line).await)[1], "Sam, Asha and 1 other changed 7 rows since.");
    })
    .await;
}

/// Scenario: Undo added rows
#[tokio::test]
#[serial]
async fn undo_added_rows() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let mut rows: Vec<(String, Option<f64>)> = (1..=8).map(|i| (format!("P-1{i:02}"), Some(1.0))).collect();
        rows.extend([("Q-1".to_string(), Some(2.0)), ("Q-2".to_string(), Some(3.0))]);
        let rows: Vec<(&str, Option<f64>)> = rows.iter().map(|(c, p)| (c.as_str(), *p)).collect();
        let (_, line) = existing::import(&request, &auth, "prices.xlsx", price_list(&rows), &mode(table, "update_or_add")).await;
        assert_eq!(
            sentences(&warning(&request, &auth, line.id).await),
            ["This removes the 2 rows it added.", "8 rows were updated; undo can't restore their old values"]
        );
        assert_eq!(undo(&request, &auth, line.id).await.0, 200);
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records.len(), 10, "the 2 are removed");
        assert_eq!(records[0][2], "1", "updates stay");
    })
    .await;
}

/// Scenario: Others have edited added rows
#[tokio::test]
#[serial]
async fn others_have_edited_added_rows() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (table, _) = my_suppliers(&request, &auth, 3).await;
        let more = workbooks::table(&["Code", "Name"], vec![vec![t("SUP-4"), t("S4")], vec![t("SUP-5"), t("S5")]]);
        let (_, line) = existing::import(&request, &auth, "more.xlsx", more, &mode(table, "add")).await;
        changes(&request, &ctx, table, 3, "sam@example.com", 5, 5).await;
        assert_eq!(
            sentences(&warning(&request, &auth, line.id).await),
            ["This removes the 2 rows it added.", "Sam changed 1 of the 2 added rows since."]
        );
        assert_eq!(undo(&request, &auth, line.id).await.0, 200);
    })
    .await;
}

/// Orders: 3 rows linking to products P-1..P-3 of `products`.
async fn orders(request: &loco_rs::TestServer, auth: &Auth, products: i64) -> i64 {
    let rows = (1..=3).map(|i| vec![t(&format!("O-{i}")), t(&format!("P-{i}"))]).collect();
    let link = ColumnChoice { position: 1, col_type: Some("Link".into()), link_to: Some(products), ..Default::default() };
    existing::new_table(request, auth, "orders.xlsx", workbooks::table(&["Order", "Product"], rows), vec![link]).await
}

/// Scenario: Other rows link to added rows
#[tokio::test]
#[serial]
async fn other_rows_link_to_added_rows() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let products = existing::products(&request, &auth).await;
        let new = workbooks::table(&["Code", "Name"], (1..=3).map(|i| vec![t(&format!("P-{i}")), t("New")]).collect());
        let (_, line) = existing::import(&request, &auth, "new.xlsx", new, &mode(products, "add")).await;
        orders(&request, &auth, products).await;
        assert_eq!(undo(&request, &auth, line.id).await, (409, "3 rows of Orders link to rows this import added.".to_string()));
        assert_eq!(records(&request, &auth, products).await.1.len(), 13, "nothing is undone");
        assert_eq!(support::line(&request, &auth, line.id).await.status, "done");
    })
    .await;
}

/// Scenario: Other rows link to a table the import created (V14)
#[tokio::test]
#[serial]
async fn other_rows_link_to_a_table_the_import_created() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = (1..=3).map(|i| vec![t(&format!("P-{i}")), t("Part")]).collect();
        let key = ColumnChoice { position: 0, key: Some(true), ..Default::default() };
        let products = existing::new_table(&request, &auth, "products.xlsx", workbooks::table(&["Code", "Name"], rows), vec![key]).await;
        let line = history(&request, &auth, products).await[0].id;
        orders(&request, &auth, products).await;
        assert_eq!(undo(&request, &auth, line).await, (409, "3 rows of Orders link to rows this import added.".to_string()));
        assert!(trashed(&request, &auth).await.is_empty(), "Products stays where it is");
    })
    .await;
}

/// Scenario: Rows from Rows to fix
#[tokio::test]
#[serial]
async fn rows_from_rows_to_fix() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = workbooks::table(
            &["Code", "Price"],
            vec![vec![t("Q-1"), C::Num(1.0)], vec![t("Q-2"), t("abc")], vec![t("Q-3"), t("x")], vec![t("Q-4"), t("y")]],
        );
        let (_, line) = existing::import(&request, &auth, "new.xlsx", file, &mode(table, "add")).await;
        let view = crate::rows_to_fix::list(&request, &auth, table, "").await;
        let price = crate::rows_to_fix::column_id(&view, "Price");
        crate::rows_to_fix::edit(&request, &auth, &crate::rows_to_fix::row(&view, 3), &[(price, "5")]).await;
        assert_eq!(records(&request, &auth, table).await.1.len(), 12);
        assert_eq!(undo(&request, &auth, line.id).await.0, 200);
        assert_eq!(records(&request, &auth, table).await.1.len(), 10, "the fixed one is removed with the others");
        let discarded = crate::rows_to_fix::list(&request, &auth, table, "?status=discarded").await;
        let reasons: Vec<Option<&str>> = discarded.rows.iter().map(|r| r.discarded_reason.as_deref()).collect();
        assert_eq!(reasons, [Some("import undone"), Some("import undone")]);
    })
    .await;
}

/// Scenario: Columns the import added stay
#[tokio::test]
#[serial]
async fn columns_the_import_added_stay() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = workbooks::table(&["Code", "Notes"], vec![vec![t("Q-1"), t("new")]]);
        let choices = featherbase::dtos::imports::ImportChoices {
            mode: Some("add".into()),
            ..existing::into(table, vec![ColumnChoice { position: 1, add_column: Some(true), ..Default::default() }])
        };
        let (_, line) = existing::import(&request, &auth, "notes.xlsx", file, &choices).await;
        assert_eq!(undo(&request, &auth, line.id).await.0, 200);
        let (names, rows) = records(&request, &auth, table).await;
        assert_eq!(names, ["Code", "Name", "Price", "Discount", "Notes"]);
        assert_eq!(rows.len(), 10);
    })
    .await;
}

/// Asha owns "Parts"; Sam (who may add) imports into it.
async fn sams_import(request: &loco_rs::TestServer, ctx: &loco_rs::app::AppContext) -> (i64, i64) {
    let asha = support::sign_in(request, "asha@example.com").await;
    let rows = vec![vec![t("P-1"), t("Bolt")]];
    let table = existing::new_table(request, &asha, "parts.xlsx", workbooks::table(&["Code", "Name"], rows), vec![]).await;
    support::grant(ctx, table, 3, true, false, false).await;
    support::grant(ctx, table, 4, true, false, false).await;
    let sam = support::sign_in(request, "sam@example.com").await;
    let more = workbooks::table(&["Code", "Name"], vec![vec![t("P-2"), t("Gear")]]);
    let (_, line) = existing::import(request, &sam, "more.xlsx", more, &mode(table, "add")).await;
    (table, line.id)
}

/// Scenario: The table's owner undoes it; An admin undoes it; Someone who can't undo
#[tokio::test]
#[serial]
async fn who_can_undo() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (table, line) = sams_import(&request, &ctx).await;
        let can_undo = |lines: Vec<featherbase::dtos::imports::ImportLineView>| lines.iter().find(|l| l.id == line).unwrap().can_undo;
        let asha = support::sign_in(&request, "asha@example.com").await;
        assert!(can_undo(history(&request, &asha, table).await), "the owner");
        let siraj = support::siraj(&request).await;
        assert!(can_undo(history(&request, &siraj, table).await), "an admin");
        let ravi = support::sign_in(&request, "ravi@example.com").await;
        assert!(!can_undo(history(&request, &ravi, table).await), "Ravi didn't run it");
        assert_eq!(undo(&request, &ravi, line).await.0, 403);
        assert_eq!(undo(&request, &asha, line).await.0, 200);
    })
    .await;
}

/// Review item 18: links from a table in the trash still refuse the undo
/// (its rows still point at the records, and it can be restored).
#[tokio::test]
#[serial]
async fn links_from_a_trashed_table_still_count() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let products = existing::products(&request, &auth).await;
        let new = workbooks::table(&["Code", "Name"], (1..=3).map(|i| vec![t(&format!("P-{i}")), t("New")]).collect());
        let (_, line) = existing::import(&request, &auth, "new.xlsx", new, &mode(products, "add")).await;
        let orders = orders(&request, &auth, products).await;
        let removed = request.delete(&format!("/api/tables/{orders}")).add_header(auth.0.clone(), auth.1.clone()).await;
        assert_eq!(removed.status_code(), 200);
        assert_eq!(undo(&request, &auth, line.id).await, (409, "3 rows of Orders link to rows this import added.".to_string()));
    })
    .await;
}

/// Review item 18: a fix takes the import's row first and is refused once
/// the import is undone, so no fixed record survives an undo.
#[tokio::test]
#[serial]
async fn a_fix_after_the_undo_is_refused() {
    use sea_orm::{ConnectionTrait, DatabaseBackend, Statement};
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = workbooks::table(&["Code", "Price"], vec![vec![t("Q-1"), t("abc")]]);
        let (_, line) = existing::import(&request, &auth, "new.xlsx", file, &mode(table, "add")).await;
        let view = crate::rows_to_fix::list(&request, &auth, table, "").await;
        let waiting = crate::rows_to_fix::row(&view, 2);
        // The undo commits between the fix's listing and its save.
        ctx.db
            .execute_raw(Statement::from_string(DatabaseBackend::Postgres, format!("UPDATE imports SET status = 'undone' WHERE id = {}", line.id)))
            .await
            .unwrap();
        let price = crate::rows_to_fix::column_id(&view, "Price");
        let (status, body) = crate::rows_to_fix::edit(&request, &auth, &waiting, &[(price, "5")]).await;
        assert_eq!((status, body["description"].as_str()), (409, Some("This import has been undone.")));
        assert_eq!(records(&request, &auth, table).await.1.len(), 10);
    })
    .await;
}

/// VERIFY-4 K30: an undo racing an import that links to the rows it would
/// remove waits for that import and then refuses with the spec's sentence
/// (rather than the import ending in "a database error").
#[tokio::test]
#[serial]
async fn an_undo_racing_a_linking_import_waits_and_refuses() {
    use featherbase::models::spreadsheet_import::run::LOCK_TABLE;
    use sea_orm::{sqlx, ConnectionTrait, DatabaseBackend, Statement};
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let products = existing::products(&request, &auth).await;
        let new = workbooks::table(&["Code", "Name"], vec![vec![t("P-1"), t("New")]]);
        let (_, line) = existing::import(&request, &auth, "new.xlsx", new, &mode(products, "add")).await;
        let rows = vec![vec![t("O-1"), t("P-101")]];
        let link = ColumnChoice { position: 1, col_type: Some("Link".into()), link_to: Some(products), ..Default::default() };
        let orders = existing::new_table(&request, &auth, "orders.xlsx", workbooks::table(&["Order", "Product"], rows), vec![link]).await;
        let q = |sql: String| async { ctx.db.query_one_raw(Statement::from_string(DatabaseBackend::Postgres, sql)).await.unwrap().unwrap().try_get_by_index::<i64>(0).unwrap() };
        let product_column = q(format!("SELECT id FROM columns WHERE table_id = {orders} AND name = 'Product'")).await;
        let p1 = q(format!("SELECT record_id FROM added_records WHERE import_id = {}", line.id)).await;
        // An import into Orders that has planned its rows (it holds Products
        // shared) and is about to write one linking to P-1.
        let mut importer = ctx.db.get_postgres_connection_pool().acquire().await.unwrap();
        sqlx::query("BEGIN").execute(&mut *importer).await.unwrap();
        sqlx::query("SELECT pg_advisory_xact_lock_shared($1, $2)").bind(LOCK_TABLE).bind(i32::try_from(products).unwrap()).execute(&mut *importer).await.unwrap();
        let undoing = undo(&request, &auth, line.id);
        let writing = async {
            tokio::time::sleep(std::time::Duration::from_millis(700)).await;
            let insert = format!("INSERT INTO data.t_{orders} (c_{product_column}) VALUES ({p1})");
            let inserted = sqlx::query(sqlx::AssertSqlSafe(insert)).execute(&mut *importer).await;
            sqlx::query("COMMIT").execute(&mut *importer).await.unwrap();
            inserted.is_ok()
        };
        let (undone, inserted) = tokio::join!(undoing, writing);
        assert!(inserted, "the linking import's row was written");
        assert_eq!(undone, (409, "1 row of Orders links to rows this import added.".to_string()));
    })
    .await;
}

/// V16: an undo while an import into the same table runs keeps the spec's
/// sentence; while an import that only links to the table runs, it says so.
#[tokio::test]
#[serial]
async fn an_undo_names_the_running_import() {
    use featherbase::models::spreadsheet_import::run::LOCK_TABLE;
    use sea_orm::sqlx;
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let products = existing::products(&request, &auth).await;
        let new = workbooks::table(&["Code", "Name"], vec![vec![t("P-1"), t("New")]]);
        let (_, line) = existing::import(&request, &auth, "new.xlsx", new, &mode(products, "add")).await;
        for (sql, said) in [
            ("SELECT pg_advisory_lock($1, $2)", "An import into Products is running; try again in a moment."),
            ("SELECT pg_advisory_lock_shared($1, $2)", "An import linking to Products is running; try again in a moment."),
        ] {
            let mut import = ctx.db.get_postgres_connection_pool().acquire().await.unwrap();
            sqlx::query(sql).bind(LOCK_TABLE).bind(i32::try_from(products).unwrap()).execute(&mut *import).await.unwrap();
            assert_eq!(undo(&request, &auth, line.id).await, (409, said.to_string()));
            sqlx::query("SELECT pg_advisory_unlock_all()").execute(&mut *import).await.unwrap();
        }
    })
    .await;
}
