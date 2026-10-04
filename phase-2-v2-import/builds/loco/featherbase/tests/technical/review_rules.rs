//! Review rules found by VERIFY-1 that sit beside the scenarios.

use featherbase::{app::App, dtos::imports::ImportChoices};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{self, workbooks};

async fn import_suppliers_as_siraj(request: &loco_rs::TestServer) {
    let auth = support::siraj(request).await;
    let up = support::upload(request, &auth, "suppliers.xlsx", workbooks::suppliers(3))
        .await
        .unwrap();
    let choices = ImportChoices {
        module_id: Some(1),
        ..Default::default()
    };
    let line = support::start(request, &auth, &up.id, &choices, &[])
        .await
        .unwrap();
    assert_eq!(line.status, "done");
}

/// K2 / V13: the review may say the name is taken, but only someone who can
/// view that table is offered "Import into Suppliers".
#[tokio::test]
#[serial]
async fn only_viewers_are_offered_the_table_whose_name_is_taken() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        import_suppliers_as_siraj(&request).await;
        let choices = ImportChoices {
            module_id: Some(1),
            ..Default::default()
        };

        let asha = support::sign_in(&request, "asha@example.com").await;
        let up = support::upload(&request, &asha, "suppliers.xlsx", workbooks::suppliers(3))
            .await
            .unwrap();
        let review = support::review(&request, &asha, &up.id, &choices).await;
        assert_eq!(
            review.destination.name_problem.as_deref(),
            Some("Purchasing already has a table called Suppliers.")
        );
        assert!(
            review.destination.existing_offer.is_none(),
            "Asha can't view Siraj's table"
        );

        let siraj = support::siraj(&request).await;
        let up = support::upload(&request, &siraj, "suppliers.xlsx", workbooks::suppliers(3))
            .await
            .unwrap();
        let review = support::review(&request, &siraj, &up.id, &choices).await;
        assert_eq!(
            review.destination.existing_offer.map(|t| t.name).as_deref(),
            Some("Suppliers")
        );
    })
    .await;
}

/// K6: starting from a module I can't create tables in, the review uses the
/// first module I can.
#[tokio::test]
#[serial]
async fn a_module_i_cant_create_in_falls_back_to_one_i_can() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let asha = support::sign_in(&request, "asha@example.com").await;
        let up = support::upload(&request, &asha, "suppliers.xlsx", workbooks::suppliers(3))
            .await
            .unwrap();
        let sales = ImportChoices {
            module_id: Some(2),
            ..Default::default()
        };
        let review = support::review(&request, &asha, &up.id, &sales).await;
        assert_eq!(review.destination.module.name, "Purchasing");
        assert!(review.can_import, "{:?}", review.blocking);
    })
    .await;
}
