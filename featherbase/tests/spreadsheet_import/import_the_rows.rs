use featherbase::{
    app::App,
    dtos::{
        imports::{ColumnChoice, ImportChoices},
        tables::TableView,
    },
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{
    self,
    workbooks::{self, t, C},
};

/// Scenario: The new table opens with every row
#[tokio::test]
#[serial]
async fn the_new_table_opens_with_every_row() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(40))
            .await
            .unwrap();
        let choices = ImportChoices {
            module_id: Some(1),
            ..Default::default()
        };
        let line = support::start(&request, &auth, &up.id, &choices, &[])
            .await
            .unwrap();
        assert_eq!(line.status, "done", "{line:?}");
        assert_eq!(line.summary, "40 added");
        let table: TableView = request
            .get(&format!(
                "/api/tables/{}?page_size=100",
                line.table_id.unwrap()
            ))
            .add_header(auth.0.clone(), auth.1.clone())
            .await
            .json();
        assert_eq!(table.name, "Suppliers");
        assert_eq!(table.total, 40);
        assert_eq!(table.records.len(), 40);
        assert_eq!(
            table.records[0].cells,
            ["Supplier 01", "SUP-001", "2", "Yes", "02/01/2020"]
        );
    })
    .await;
}

/// Scenario: Rows that don't fit wait
#[tokio::test]
#[serial]
async fn rows_that_dont_fit_wait() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = (2..=41)
            .map(|r| {
                vec![
                    t(&format!("S{r}")),
                    if r == 17 || r == 31 {
                        t("n/a")
                    } else {
                        C::Num(3.0)
                    },
                ]
            })
            .collect();
        let up = support::upload(
            &request,
            &auth,
            "suppliers.xlsx",
            workbooks::table(&["Name", "Rating"], rows),
        )
        .await
        .unwrap();
        let choices = ImportChoices {
            module_id: Some(1),
            columns: vec![ColumnChoice {
                position: 1,
                col_type: Some("Whole number".into()),
                ..Default::default()
            }],
            ..Default::default()
        };
        let line = support::start(&request, &auth, &up.id, &choices, &[17, 31])
            .await
            .unwrap();
        assert_eq!(line.summary, "38 added · 2 sent to Rows to fix");
        assert_eq!(line.sent_to_fix, 2);
        let table: TableView = request
            .get(&format!("/api/tables/{}", line.table_id.unwrap()))
            .add_header(auth.0.clone(), auth.1.clone())
            .await
            .json();
        assert_eq!(
            (table.total, table.rows_to_fix_open),
            (38, 2),
            "the summary links to them"
        );
    })
    .await;
}

/// Products P-1 to P-<n>, and a price list updating every one of them.
async fn products_and_prices(request: &loco_rs::TestServer, auth: &super::existing::Auth, n: u32) -> (i64, Vec<u8>) {
    use featherbase::dtos::imports::ColumnChoice;
    let rows = (1..=n).map(|i| vec![t(&format!("P-{i}")), C::Num(f64::from(i))]).collect();
    let columns = vec![
        ColumnChoice { position: 0, key: Some(true), ..Default::default() },
        ColumnChoice { position: 1, col_type: Some("Number".into()), ..Default::default() },
    ];
    let table = super::existing::new_table(request, auth, "products.xlsx", workbooks::table(&["Code", "Price"], rows), columns).await;
    let prices = (1..=n).map(|i| vec![t(&format!("P-{i}")), C::Num(f64::from(i) + 0.5)]).collect();
    (table, workbooks::table(&["Code", "Price"], prices))
}

/// Scenario: A large update needs typing
#[tokio::test]
#[serial]
async fn a_large_update_needs_typing() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (table, prices) = products_and_prices(&request, &auth, 1_200).await;
        let choices = super::existing::into(table, vec![]);
        let (upload, review) = super::existing::review(&request, &auth, "prices.xlsx", prices, &choices).await;
        assert_eq!(review.preview.counts_text, "1,200 will be updated");
        assert_eq!(review.preview.confirm_count, Some(1_200));
        for typed in [None, Some(1_199)] {
            let refused = support::start_typed(&request, &auth, &upload, &choices, typed).await.unwrap_err();
            assert_eq!(refused, (400, "Type 1200 to confirm updating 1,200 rows.".to_string()));
        }
        let line = support::start_typed(&request, &auth, &upload, &choices, Some(1_200)).await.unwrap();
        assert_eq!((line.status.as_str(), line.summary.as_str()), ("done", "1,200 updated"));
    })
    .await;
}

/// Scenario: A smaller update needs no typing
#[tokio::test]
#[serial]
async fn a_smaller_update_needs_no_typing() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (table, prices) = products_and_prices(&request, &auth, 1_000).await;
        let choices = super::existing::into(table, vec![]);
        let (upload, review) = super::existing::review(&request, &auth, "prices.xlsx", prices, &choices).await;
        assert_eq!(review.preview.confirm_count, None);
        let line = support::start_typed(&request, &auth, &upload, &choices, None).await.unwrap();
        assert_eq!((line.status.as_str(), line.summary.as_str()), ("done", "1,000 updated"));
    })
    .await;
}
