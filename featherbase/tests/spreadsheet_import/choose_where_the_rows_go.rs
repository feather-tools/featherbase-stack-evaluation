use featherbase::{app::App, dtos::imports::ImportChoices};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{self, workbooks};

/// Scenario: Into a new table
#[tokio::test]
#[serial]
async fn into_a_new_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(
            &request,
            &auth,
            "suppliers-2026.xlsx",
            workbooks::suppliers(5),
        )
        .await
        .unwrap();
        let purchasing = ImportChoices {
            module_id: Some(1),
            ..Default::default()
        };
        let review = support::review(&request, &auth, &up.id, &purchasing).await;
        assert_eq!(review.destination.kind, "new");
        assert_eq!(review.destination.table_name, "Suppliers");
        assert_eq!(review.destination.module.name, "Purchasing");
    })
    .await;
}
