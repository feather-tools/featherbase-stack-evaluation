use featherbase::{
    app::App,
    dtos::tables::TableView,
    models::_entities::{imports, rows_to_fix},
};
use loco_rs::testing::prelude::*;
use sea_orm::{ActiveModelTrait, ActiveValue::Set, EntityTrait};
use serial_test::serial;

use super::{column_id, edit, import, list, row, suppliers_with_problems};
use crate::support;

/// Scenario: A row waits with its problems
#[tokio::test]
#[serial]
async fn a_row_waits_with_its_problems() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let line = import(&request, &auth, "suppliers.xlsx", bytes, columns).await;
        let view = list(&request, &auth, line.table_id.unwrap(), "").await;
        let r17 = row(&view, 17);
        assert_eq!((r17.status.as_str(), r17.action.as_str()), ("open", "add"));
        assert_eq!(r17.file_name, "suppliers.xlsx");
        assert_eq!(r17.reason, "Rating: “n/a” isn't a whole number");
        let rating = r17
            .cells
            .iter()
            .find(|c| c.column_id == column_id(&view, "Rating"))
            .unwrap();
        assert_eq!(
            rating.problem.as_deref(),
            Some("isn't a whole number"),
            "Rating is highlighted"
        );
    })
    .await;
}

/// Scenario: The count on the table
#[tokio::test]
#[serial]
async fn the_count_on_the_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let line = import(&request, &auth, "suppliers.xlsx", bytes, columns).await;
        let table: TableView = request
            .get(&format!("/api/tables/{}", line.table_id.unwrap()))
            .add_header(auth.0.clone(), auth.1.clone())
            .await
            .json();
        assert_eq!(
            table.rows_to_fix_open, 3,
            "the tab reads \"Rows to fix (3)\""
        );
    })
    .await;
}

/// Scenario: See the original value
#[tokio::test]
#[serial]
async fn see_the_original_value() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let view = list(&request, &auth, table, "").await;
        let rating = column_id(&view, "Rating");
        let (status, _) = edit(&request, &auth, &row(&view, 17), &[(rating, "three")]).await;
        assert_eq!(status, 200);
        let r17 = row(&list(&request, &auth, table, "").await, 17);
        let cell = r17.cells.iter().find(|c| c.column_id == rating).unwrap();
        assert_eq!(
            (cell.text.as_str(), cell.original.as_deref()),
            ("three", Some("n/a"))
        );
    })
    .await;
}

/// Scenario: Filter by import
#[tokio::test]
#[serial]
async fn filter_by_import() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let line = import(&request, &auth, "suppliers.xlsx", bytes, columns).await;
        let table = line.table_id.unwrap();
        // A second import's waiting row in the same table (imports into an
        // existing table arrive in slice 5).
        let other = imports::ActiveModel {
            table_id: Set(Some(table)),
            destination: Set("existing".into()),
            table_name: Set("Suppliers".into()),
            created_table: Set(false),
            original_key: Set("imports/x".into()),
            file_name: Set("vendors.csv".into()),
            status: Set("done".into()),
            created_by: Set(1),
            previewed_to_fix_rows: Set(serde_json::json!([])),
            total_rows: Set(1),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await
        .unwrap();
        let mut copy: rows_to_fix::ActiveModel = rows_to_fix::Entity::find()
            .one(&ctx.db)
            .await
            .unwrap()
            .unwrap()
            .into();
        copy.id = sea_orm::ActiveValue::NotSet;
        copy.import_id = Set(other.id);
        copy.row_number = Set(5);
        copy.insert(&ctx.db).await.unwrap();

        let all = list(&request, &auth, table, "").await;
        assert_eq!(all.rows.len(), 4);
        let mine = list(&request, &auth, table, &format!("?import={}", line.id)).await;
        assert_eq!(mine.rows.len(), 3);
        assert!(mine.rows.iter().all(|r| r.file_name == "suppliers.xlsx"));
    })
    .await;
}

/// Scenario: Filter by problem
#[tokio::test]
#[serial]
async fn filter_by_problem() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let view = list(
            &request,
            &auth,
            table,
            "?problem=isn%27t%20a%20whole%20number",
        )
        .await;
        let mut numbers: Vec<u32> = view.rows.iter().map(|r| r.row_number).collect();
        numbers.sort_unstable();
        assert_eq!(numbers, [17, 31]);
    })
    .await;
}
