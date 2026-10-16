use featherbase::app::App;
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{column_id, edit, list, row};
use crate::{
    spreadsheet_import::{existing::{self, mode}, see_past_imports::history},
    support::{self, workbooks::{self, t, C}},
};

/// Scenario: Rows left from one import
#[tokio::test]
#[serial]
async fn rows_left_from_one_import() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = workbooks::table(
            &["Code", "Price"],
            (1..=18).map(|i| vec![t(&format!("Q-{i}")), t("abc")]).chain([vec![t("Q-99"), C::Num(1.0)]]).collect(),
        );
        existing::import(&request, &auth, "new.xlsx", file, &mode(table, "add")).await;
        let view = list(&request, &auth, table, "").await;
        let price = column_id(&view, "Price");
        for number in 2..=13 {
            edit(&request, &auth, &row(&view, number), &[(price, "5")]).await;
        }
        for number in 14..=15 {
            let r = row(&view, number);
            request
                .post(&format!("/api/rows-to-fix/{}/discard", r.id))
                .add_header(auth.0.clone(), auth.1.clone())
                .json(&serde_json::json!({"reason": "not needed"}))
                .await;
        }
        let line = history(&request, &auth, table).await.into_iter().find(|l| l.file_name == "new.xlsx").unwrap();
        assert_eq!(line.left_to_fix.as_deref(), Some("4 of 18 left to fix"));
    })
    .await;
}
