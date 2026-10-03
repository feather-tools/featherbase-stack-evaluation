use featherbase::{app::App, dtos::imports::ImportChoices};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{self, workbooks};

/// Scenario: Samples and counts
#[tokio::test]
#[serial]
async fn samples_and_counts() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(40))
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        let summary: Vec<(&str, &str)> = review
            .columns
            .iter()
            .map(|c| (c.name.as_str(), c.col_type.as_str()))
            .collect();
        assert_eq!(
            summary,
            vec![
                ("Name", "Text"),
                ("Code", "Text"),
                ("Rating", "Whole number"),
                ("Active", "Yes/No"),
                ("Since", "Date"),
            ]
        );
        for column in &review.columns {
            assert_eq!(column.samples.len(), 3, "{}", column.name);
            assert_eq!(column.fit_text, "all 40 fit", "{}", column.name);
        }
        assert_eq!(
            review.columns[0].samples,
            ["Supplier 01", "Supplier 02", "Supplier 03"]
        );
        assert_eq!(review.columns[3].samples, ["Yes", "Yes", "No"]);
        assert_eq!(
            review.columns[4].samples,
            ["02/01/2020", "03/01/2020", "04/01/2020"]
        );
    })
    .await;
}
