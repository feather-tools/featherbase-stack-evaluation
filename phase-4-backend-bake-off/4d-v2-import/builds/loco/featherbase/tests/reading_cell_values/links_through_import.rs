//! VERIFY-2 K15: "Link to…" survives the import: the target is stored, the
//! column has a foreign key with ON DELETE RESTRICT, the rows the preview
//! matched are added with the linked ids, and a link cell can be fixed.

use featherbase::{app::App, dtos::imports::ColumnChoice};
use loco_rs::testing::prelude::*;
use sea_orm::{ConnectionTrait, DatabaseBackend, Statement};
use serial_test::serial;

use crate::{
    rows_to_fix::{column_id, edit, import, list, row},
    support::{self, workbooks::{self, t, C}},
};

async fn query_i64(ctx: &loco_rs::app::AppContext, sql: &str) -> Vec<Option<i64>> {
    ctx.db
        .query_all_raw(Statement::from_string(DatabaseBackend::Postgres, sql.to_string()))
        .await
        .unwrap()
        .iter()
        .map(|r| r.try_get_by_index::<Option<i64>>(0).unwrap())
        .collect()
}

#[tokio::test]
#[serial]
async fn a_link_survives_the_import() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let products = workbooks::table(
            &["Code", "Name"],
            vec![vec![t("P-1"), t("Bolt")], vec![t("P-2"), t("Gear")], vec![t("P-3"), t("Gear")], vec![t("P-4"), t("Widget")]],
        );
        let key = ColumnChoice { position: 0, key: Some(true), ..Default::default() };
        let products = import(&request, &auth, "products.xlsx", products, vec![key]).await.table_id.unwrap();
        let orders = workbooks::table(
            &["Order", "Product", "Qty"],
            vec![
                vec![t("O-1"), t("p-1"), C::Num(1.0)],
                vec![t("O-2"), t("Widget"), C::Num(2.0)],
                vec![t("O-3"), t("P-2"), C::Num(3.0)],
                vec![t("O-4"), t("Bolt"), C::Num(4.0)],
                vec![t("O-5"), t("P-4"), C::Num(5.0)],
                vec![t("O-6"), t("Gear"), C::Num(6.0)],
                vec![t("O-7"), t("nothing"), C::Num(7.0)],
                vec![t("O-8"), t("12"), C::Num(8.0)],
            ],
        );
        let link = ColumnChoice { position: 1, col_type: Some("Link".into()), link_to: Some(products), ..Default::default() };
        let line = import(&request, &auth, "orders.xlsx", orders, vec![link]).await;
        assert_eq!(line.summary, "5 added · 3 sent to Rows to fix");
        let orders = line.table_id.unwrap();
        let product_column = query_i64(&ctx, &format!("SELECT id FROM columns WHERE table_id = {orders} AND name = 'Product'")).await[0].unwrap();
        // The target is stored, and the foreign key restricts deletes.
        let target = query_i64(&ctx, &format!("SELECT link_to_table_id FROM columns WHERE id = {product_column}")).await;
        assert_eq!(target, [Some(products)]);
        let restrict = query_i64(
            &ctx,
            &format!("SELECT count(*) FROM pg_constraint WHERE conrelid = 'data.t_{orders}'::regclass AND contype = 'f' AND confdeltype = 'r'"),
        )
        .await;
        assert_eq!(restrict, [Some(1)]);
        // The stored ids are the products' ids (P-1, P-4, P-2, P-1, P-4).
        let ids = query_i64(&ctx, &format!("SELECT c_{product_column} FROM data.t_{orders} ORDER BY id")).await;
        assert_eq!(ids, [Some(1), Some(4), Some(2), Some(1), Some(4)]);

        // A waiting link cell can be fixed.
        let view = list(&request, &auth, orders, "").await;
        // VERIFY-3 K24: the two-matches reason, as the spec words it.
        assert_eq!(row(&view, 7).reason, "Product: “Gear” matches more than one row in Products");
        let r7 = row(&view, 8);
        assert_eq!(r7.reason, "Product: “nothing” matches no row in Products");
        let (status, body) = edit(&request, &auth, &r7, &[(column_id(&view, "Product"), "P-3")]).await;
        assert_eq!((status, body["status"].as_str()), (200, Some("added")), "{body}");
        let ids = query_i64(&ctx, &format!("SELECT c_{product_column} FROM data.t_{orders} ORDER BY id DESC LIMIT 1")).await;
        assert_eq!(ids, [Some(3)]);
    })
    .await;
}

/// Review item 15: into an existing table with a link column, the file's
/// values are matched to the destination column's own target (no "Link
/// to…" choice is made on the file column).
#[tokio::test]
#[serial]
async fn links_into_an_existing_link_column() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let products = workbooks::table(&["Code", "Name"], vec![vec![t("P-1"), t("Bolt")], vec![t("P-2"), t("Gear")]]);
        let key = ColumnChoice { position: 0, key: Some(true), ..Default::default() };
        let products = import(&request, &auth, "products.xlsx", products, vec![key]).await.table_id.unwrap();
        let first = workbooks::table(&["Order", "Product"], vec![vec![t("O-1"), t("P-1")]]);
        let link = ColumnChoice { position: 1, col_type: Some("Link".into()), link_to: Some(products), ..Default::default() };
        let orders = import(&request, &auth, "orders.xlsx", first, vec![link]).await.table_id.unwrap();

        let more = workbooks::table(&["Order", "Product"], vec![vec![t("O-2"), t("gear")], vec![t("O-3"), t("P-9")]]);
        let choices = crate::spreadsheet_import::existing::mode(orders, "add");
        let (review, line) = crate::spreadsheet_import::existing::import(&request, &auth, "more.xlsx", more, &choices).await;
        assert_eq!(review.columns[1].samples, ["Gear", "P-9"]);
        assert_eq!(line.summary, "1 added · 1 sent to Rows to fix");
        let product_column = query_i64(&ctx, &format!("SELECT id FROM columns WHERE table_id = {orders} AND name = 'Product'")).await[0].unwrap();
        let ids = query_i64(&ctx, &format!("SELECT c_{product_column} FROM data.t_{orders} ORDER BY id")).await;
        assert_eq!(ids, [Some(1), Some(2)]);
        let waiting = crate::spreadsheet_import::existing::waiting(&request, &auth, orders).await;
        assert_eq!(waiting[0].2, "Product: “P-9” matches no row in Products");
    })
    .await;
}

/// VERIFY-3 K21 (L7): a Link column shows the linked record's display
/// column in the table view, not its id.
#[tokio::test]
#[serial]
async fn a_link_shows_as_the_linked_record() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let products = workbooks::table(&["Code", "Name"], vec![vec![t("P-1"), t("Bolt")], vec![t("P-2"), t("Gear")]]);
        let key = ColumnChoice { position: 0, key: Some(true), ..Default::default() };
        let products = import(&request, &auth, "products.xlsx", products, vec![key]).await.table_id.unwrap();
        let orders = workbooks::table(&["Order", "Product"], vec![vec![t("O-1"), t("P-2")], vec![t("O-2"), t("p-1")]]);
        let link = ColumnChoice { position: 1, col_type: Some("Link".into()), link_to: Some(products), ..Default::default() };
        let orders = import(&request, &auth, "orders.xlsx", orders, vec![link]).await.table_id.unwrap();
        let (_, rows) = crate::spreadsheet_import::existing::records(&request, &auth, orders).await;
        assert_eq!(rows, [["O-1", "Gear"], ["O-2", "Bolt"]]);
    })
    .await;
}
