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
