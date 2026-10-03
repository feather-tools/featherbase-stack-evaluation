use featherbase::{app::App, dtos::imports::ImportChoices};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{self, workbooks};

/// Scenario: Everything fits
#[tokio::test]
#[serial]
async fn everything_fits() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(40))
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        assert_eq!(review.preview.counts_text, "40 will be added");
        assert_eq!(review.preview.button_label, "Import 40 rows");
        assert!(review.can_import, "{:?}", review.blocking);
    })
    .await;
}
