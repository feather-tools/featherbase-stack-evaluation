use featherbase::{
    app::App,
    dtos::{imports::ColumnChoice, tables::TableView},
    models::spreadsheet_import::run::LOCK_TABLE,
};
use loco_rs::testing::prelude::*;
use sea_orm::sqlx;
use serial_test::serial;

use super::{column_id, edit, import, list, row, suppliers_with_problems};
use crate::support::{
    self,
    workbooks::{self, t, C},
};

async fn table_view(request: &loco_rs::TestServer, auth: &super::Auth, table: i64) -> TableView {
    request
        .get(&format!("/api/tables/{table}?page_size=100"))
        .add_header(auth.0.clone(), auth.1.clone())
        .await
        .json()
}

/// Scenario: A fixed row joins the table
#[tokio::test]
#[serial]
async fn a_fixed_row_joins_the_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let view = list(&request, &auth, table, "").await;
        let (status, body) = edit(
            &request,
            &auth,
            &row(&view, 17),
            &[(column_id(&view, "Rating"), "3")],
        )
        .await;
        assert_eq!(status, 200, "{body}");
        assert_eq!(body["status"], "added");
        let after = table_view(&request, &auth, table).await;
        assert_eq!(after.total, 38);
        assert!(after
            .records
            .iter()
            .any(|r| r.cells[0] == "Supplier 17" && r.cells[2] == "3"));
    })
    .await;
}

/// Scenario: A repeated key is checked against the table
#[tokio::test]
#[serial]
async fn a_repeated_key_is_checked_against_the_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = (2..=10)
            .map(|r| {
                vec![
                    t(if r == 3 || r == 9 {
                        "P-101"
                    } else {
                        [
                            "P-1", "P-2", "P-3", "P-4", "P-5", "P-6", "P-7", "P-8", "P-9", "P-10",
                        ][r as usize - 2]
                    }),
                    t(&format!("Part {r}")),
                ]
            })
            .collect();
        let key = ColumnChoice {
            position: 0,
            key: Some(true),
            ..Default::default()
        };
        let table = import(
            &request,
            &auth,
            "parts.xlsx",
            workbooks::table(&["Code", "Name"], rows),
            vec![key],
        )
        .await
        .table_id
        .unwrap();
        // Row 3 was added by the import; row 9 now repeats a key in the table.
        let r9 = row(&list(&request, &auth, table, "").await, 9);
        assert_eq!(r9.reason, "Code: “P-101” already exists");
    })
    .await;
}

/// Scenario: Still doesn't fit
#[tokio::test]
#[serial]
async fn still_doesnt_fit() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let view = list(&request, &auth, table, "").await;
        let (status, body) = edit(
            &request,
            &auth,
            &row(&view, 17),
            &[(column_id(&view, "Rating"), "three")],
        )
        .await;
        assert_eq!(status, 200);
        assert_eq!(body["status"], "open");
        assert_eq!(body["reason"], "Rating: “three” isn't a whole number");
    })
    .await;
}

/// Scenario: Fixing while an import runs
#[tokio::test]
#[serial]
async fn fixing_while_an_import_runs() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let view = list(&request, &auth, table, "").await;
        // An import into Suppliers holds the table.
        let mut importer = ctx
            .db
            .get_postgres_connection_pool()
            .acquire()
            .await
            .unwrap();
        sqlx::query("SELECT pg_advisory_lock($1, $2)")
            .bind(LOCK_TABLE)
            .bind(i32::try_from(table).unwrap())
            .execute(&mut *importer)
            .await
            .unwrap();
        let rating = column_id(&view, "Rating");
        let started = std::time::Instant::now();
        let (status, body) = edit(&request, &auth, &row(&view, 17), &[(rating, "3")]).await;
        assert_eq!(status, 409, "{body}");
        assert_eq!(
            body["description"],
            "An import into Suppliers is running; try again in a moment."
        );
        assert!(started.elapsed() < std::time::Duration::from_secs(10));
        sqlx::query("SELECT pg_advisory_unlock_all()")
            .execute(&mut *importer)
            .await
            .unwrap();
        // The edit is kept.
        let r17 = row(&list(&request, &auth, table, "").await, 17);
        assert_eq!(r17.status, "open");
        assert_eq!(
            r17.cells
                .iter()
                .find(|c| c.column_id == rating)
                .unwrap()
                .text,
            "3"
        );
        // VERIFY-2 K18: its problems are those of the kept edit, not the old ones.
        assert_eq!((r17.reason.as_str(), r17.fits_now), ("", true));
    })
    .await;
}

/// Scenario: Typed text is read as the import read it
#[tokio::test]
#[serial]
async fn typed_text_is_read_as_the_import_read_it() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let bytes = workbooks::table(
            &["Name", "Rating", "Since"],
            vec![
                vec![t("Acme"), C::Num(4.0), t("25/12/2020")],
                vec![t("Bharat"), t("n/a"), t("soon")],
                vec![t("Kovai"), C::Num(5.0), t("03/04/2019")],
            ],
        );
        let since = ColumnChoice {
            position: 2,
            col_type: Some("Date".into()),
            ..Default::default()
        };
        let table = import(&request, &auth, "suppliers.xlsx", bytes, vec![since])
            .await
            .table_id
            .unwrap();
        let view = list(&request, &auth, table, "").await;
        let (status, body) = edit(
            &request,
            &auth,
            &row(&view, 3),
            &[
                (column_id(&view, "Rating"), "3"),
                (column_id(&view, "Since"), "11/02/2021"),
            ],
        )
        .await;
        assert_eq!(
            (status, body["status"].as_str()),
            (200, Some("added")),
            "{body}"
        );
        let after = table_view(&request, &auth, table).await;
        let bharat = after
            .records
            .iter()
            .find(|r| r.cells[0] == "Bharat")
            .unwrap();
        assert_eq!(
            bharat.cells[2], "11/02/2021",
            "11 February 2021, shown day/month"
        );
    })
    .await;
}

/// Scenario: Someone else changed the row
#[tokio::test]
#[serial]
async fn someone_else_changed_the_row() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let siraj = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &siraj, "suppliers.xlsx", bytes, columns).await.table_id.unwrap();
        support::grant(&ctx, table, 2, true, true, false).await;
        let asha = support::sign_in(&request, "asha@example.com").await;
        let view = list(&request, &siraj, table, "").await;
        let rating = column_id(&view, "Rating");
        let opened = row(&view, 17);
        // Asha saves row 17 while I am editing it.
        let (status, _) = edit(&request, &asha, &opened, &[(rating, "three")]).await;
        assert_eq!(status, 200);
        let (status, body) = edit(&request, &siraj, &opened, &[(rating, "4")]).await;
        assert_eq!(status, 409);
        assert_eq!(body["description"], "Asha changed this row while you were editing it. Your change wasn't saved.");
        let now = &body["errors"];
        assert_eq!(now["reason"], "Rating: “three” isn't a whole number", "the row as it is now");
    })
    .await;
}

/// VERIFY-2 K14: after a fix saves a key, other waiting rows holding the
/// same key are checked again.
#[tokio::test]
#[serial]
async fn a_saved_key_rechecks_the_other_waiting_rows() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = (2..=10)
            .map(|r| {
                let code = if r == 3 || r == 9 { "P-101".to_string() } else { format!("P-{r}") };
                vec![t(&code), if r == 3 { C::Blank } else { t(&format!("Part {r}")) }]
            })
            .collect();
        let columns = vec![
            ColumnChoice { position: 0, key: Some(true), ..Default::default() },
            ColumnChoice { position: 1, required: Some(true), ..Default::default() },
        ];
        let table = import(&request, &auth, "parts.xlsx", workbooks::table(&["Code", "Name"], rows), columns).await.table_id.unwrap();
        let view = list(&request, &auth, table, "").await;
        // Row 9 repeats row 3's key, and row 3 isn't in the table yet.
        assert_eq!(row(&view, 9).reason, "Code: “P-101” is also in row 3");
        let (status, body) = edit(&request, &auth, &row(&view, 3), &[(column_id(&view, "Name"), "Bolt")]).await;
        assert_eq!((status, body["status"].as_str()), (200, Some("added")));
        let r9 = row(&list(&request, &auth, table, "").await, 9);
        assert_eq!((r9.reason.as_str(), r9.fits_now), ("Code: “P-101” already exists", false));
    })
    .await;
}
