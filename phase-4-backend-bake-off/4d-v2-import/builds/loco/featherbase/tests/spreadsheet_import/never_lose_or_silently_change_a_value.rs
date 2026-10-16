use featherbase::{app::App, dtos::imports::ColumnChoice};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::{
    rows_to_fix::{import, list, row},
    support::{
        self,
        workbooks::{self, t, C},
    },
};

/// Scenario: A value is never blanked
#[tokio::test]
#[serial]
async fn a_value_is_never_blanked() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = (2..=20)
            .map(|r| {
                vec![
                    t(&format!("S{r}")),
                    if r == 17 { t("twelve") } else { C::Num(4.0) },
                ]
            })
            .collect();
        let whole = ColumnChoice {
            position: 1,
            col_type: Some("Whole number".into()),
            ..Default::default()
        };
        let line = import(
            &request,
            &auth,
            "suppliers.xlsx",
            workbooks::table(&["Name", "Rating"], rows),
            vec![whole],
        )
        .await;
        let r17 = row(&list(&request, &auth, line.table_id.unwrap(), "").await, 17);
        assert!(
            r17.cells.iter().any(|c| c.text == "twelve"),
            "row 17 holds \"twelve\""
        );
        assert_eq!(line.summary, "18 added · 1 sent to Rows to fix");
    })
    .await;
}

/// A NUL can't be stored by Postgres; the row still waits, holding it.
#[tokio::test]
#[serial]
async fn a_nul_waits_in_rows_to_fix() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let csv = "Name,Code\nAcme,A1\nBad\u{0}Name,B2\nKovai,K3\n";
        let line = import(
            &request,
            &auth,
            "suppliers.csv",
            csv.as_bytes().to_vec(),
            vec![],
        )
        .await;
        let view = list(&request, &auth, line.table_id.unwrap(), "").await;
        let r3 = row(&view, 3);
        assert_eq!(
            r3.reason,
            "Name: “Bad\u{0}Name” has a character that can't be stored"
        );
        assert!(r3.cells.iter().any(|c| c.text == "Bad\u{0}Name"));
    })
    .await;
}
