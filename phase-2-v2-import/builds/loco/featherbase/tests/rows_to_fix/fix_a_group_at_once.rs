use featherbase::{
    app::App,
    dtos::{imports::ColumnChoice, tables::TableView},
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{column_id, edit, group_fix, import, list, row, suppliers_with_problems};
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

/// Scenario: Round all
#[tokio::test]
#[serial]
async fn round_all() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let mut rows: Vec<Vec<C>> = (1..=10).map(|i| vec![t(&format!("Item {i}")), C::Num(f64::from(i))]).collect();
        rows.extend([vec![t("Odd 1"), C::Num(3.5)], vec![t("Odd 2"), C::Num(2.5)], vec![t("Odd 3"), C::Num(4.25)]]);
        let whole = ColumnChoice { position: 1, col_type: Some("Whole number".into()), ..Default::default() };
        let table = import(&request, &auth, "stock.xlsx", workbooks::table(&["Item", "Quantity"], rows), vec![whole]).await.table_id.unwrap();
        let view = list(&request, &auth, table, "").await;
        let quantity = column_id(&view, "Quantity");
        let offer = view.fixes.iter().find(|f| f.kind == "round" && f.column_id == quantity).expect("Round all offered");
        assert_eq!(offer.label, "Round all 3");
        group_fix(&request, &auth, table, "round", quantity, None, None).await;
        let after = table_view(&request, &auth, table).await;
        let q = |name: &str| after.records.iter().find(|r| r.cells[0] == name).map(|r| r.cells[1].clone());
        assert_eq!((q("Odd 1"), q("Odd 2"), q("Odd 3")), (Some("4".into()), Some("3".into()), Some("4".into())));
        // Each record's history says it was rounded.
        let notes: Vec<Option<String>> = sea_orm::ConnectionTrait::query_all_raw(
            &ctx.db,
            sea_orm::Statement::from_string(
                sea_orm::DatabaseBackend::Postgres,
                format!("SELECT note FROM record_changes WHERE table_id = {table} AND record_id > 10 ORDER BY record_id"),
            ),
        )
        .await
        .unwrap()
        .iter()
        .map(|r| r.try_get_by_index(0).unwrap())
        .collect();
        assert_eq!(notes.len(), 3);
        assert!(notes.iter().all(|n| n.as_deref().is_some_and(|n| n.contains("rounded"))), "{notes:?}");
    })
    .await;
}

/// Scenario: Add as an option (covered by an API test: it can't arise in a
/// new-table import, so the two rows get "Pune" while being fixed)
#[tokio::test]
#[serial]
async fn add_as_an_option() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let view = list(&request, &auth, table, "").await;
        let (rating, city) = (column_id(&view, "Rating"), column_id(&view, "City"));
        for number in [17, 31] {
            let (status, body) = edit(
                &request,
                &auth,
                &row(&view, number),
                &[(rating, "3"), (city, "Pune")],
            )
            .await;
            assert_eq!(
                (status, body["reason"].as_str()),
                (200, Some("City: “Pune” isn't one of the options"))
            );
        }
        let view = list(&request, &auth, table, "").await;
        let offer = view
            .fixes
            .iter()
            .find(|f| f.kind == "add_option")
            .expect("offered");
        assert_eq!(offer.label, "Add Pune as an option");
        group_fix(
            &request,
            &auth,
            table,
            "add_option",
            city,
            Some("Pune"),
            None,
        )
        .await;
        let after = table_view(&request, &auth, table).await;
        assert_eq!(
            after
                .records
                .iter()
                .filter(|r| r.cells[3] == "Pune")
                .count(),
            2
        );
        assert_eq!(list(&request, &auth, table, "").await.open_count, 1);
    })
    .await;
}

fn five_without_names() -> (Vec<u8>, Vec<ColumnChoice>) {
    let rows = (1..=10)
        .map(|i| {
            vec![
                if i <= 5 {
                    C::Blank
                } else {
                    t(&format!("Supplier {i}"))
                },
                t(&format!("SUP-{i}")),
            ]
        })
        .collect();
    let required = ColumnChoice {
        position: 0,
        required: Some(true),
        ..Default::default()
    };
    (
        workbooks::table(&["Supplier name", "Code"], rows),
        vec![required],
    )
}

/// Scenario: Fill all with a value
#[tokio::test]
#[serial]
async fn fill_all_with_a_value() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = five_without_names();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let view = list(&request, &auth, table, "").await;
        let name = column_id(&view, "Supplier name");
        assert!(view
            .fixes
            .iter()
            .any(|f| f.kind == "fill" && f.label == "Fill all with…"));
        group_fix(&request, &auth, table, "fill", name, Some("Unknown"), None).await;
        let after = table_view(&request, &auth, table).await;
        assert_eq!(
            after
                .records
                .iter()
                .filter(|r| r.cells[0] == "Unknown")
                .count(),
            5
        );
    })
    .await;
}

/// Scenario: Fill only the selected rows
#[tokio::test]
#[serial]
async fn fill_only_the_selected_rows() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = five_without_names();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let view = list(&request, &auth, table, "").await;
        let name = column_id(&view, "Supplier name");
        let chosen: Vec<i64> = view.rows.iter().take(2).map(|r| r.id).collect();
        group_fix(
            &request,
            &auth,
            table,
            "fill",
            name,
            Some("Unknown"),
            Some(chosen),
        )
        .await;
        assert_eq!(
            table_view(&request, &auth, table)
                .await
                .records
                .iter()
                .filter(|r| r.cells[0] == "Unknown")
                .count(),
            2
        );
        assert_eq!(list(&request, &auth, table, "").await.open_count, 3);
    })
    .await;
}

/// Scenario: Make the column Long text
#[tokio::test]
#[serial]
async fn make_the_column_long_text() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = vec![
            vec![t("Acme"), t("short")],
            vec![t("Bharat"), t(&"x".repeat(300))],
            vec![t("Kovai"), t("ok")],
        ];
        let text = ColumnChoice {
            position: 1,
            col_type: Some("Text".into()),
            ..Default::default()
        };
        let table = import(
            &request,
            &auth,
            "suppliers.xlsx",
            workbooks::table(&["Name", "Notes"], rows),
            vec![text],
        )
        .await
        .table_id
        .unwrap();
        let view = list(&request, &auth, table, "").await;
        let notes = column_id(&view, "Notes");
        assert!(view
            .fixes
            .iter()
            .any(|f| f.kind == "long_text" && f.label == "Make Notes Long text"));
        group_fix(&request, &auth, table, "long_text", notes, None, None).await;
        let after = table_view(&request, &auth, table).await;
        assert_eq!(after.columns[1].col_type, "Long text");
        assert_eq!(after.total, 3);
    })
    .await;
}

/// Scenario: A fixer who can't change the table
#[tokio::test]
#[serial]
async fn a_fixer_who_cant_change_the_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let view = list(&request, &auth, table, "").await;
        let (rating, city) = (column_id(&view, "Rating"), column_id(&view, "City"));
        edit(
            &request,
            &auth,
            &row(&view, 17),
            &[(rating, "3"), (city, "Pune")],
        )
        .await;
        // Asha can edit records but not change columns.
        support::grant(&ctx, table, 2, true, true, false).await;
        let asha = support::sign_in(&request, "asha@example.com").await;
        let hers = list(&request, &asha, table, "").await;
        assert!(
            !hers
                .fixes
                .iter()
                .any(|f| f.kind == "add_option" || f.kind == "long_text"),
            "{:?}",
            hers.fixes
        );
        let response = request
            .post(&format!("/api/tables/{table}/rows-to-fix/fixes"))
            .add_header(asha.0.clone(), asha.1.clone())
            .json(&serde_json::json!({"kind": "add_option", "column_id": city, "value": "Pune"}))
            .await;
        assert_eq!(response.status_code(), 403);
    })
    .await;
}
