use featherbase::{
    app::App,
    dtos::imports::{DestinationChoice, ImportChoices},
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{
    self,
    workbooks::{self, t},
};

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

async fn review_as_siraj(
    request: &loco_rs::TestServer,
    file_name: &str,
    bytes: Vec<u8>,
    choices: ImportChoices,
) -> featherbase::dtos::imports::Review {
    let auth = support::siraj(request).await;
    let up = support::upload(request, &auth, file_name, bytes)
        .await
        .unwrap();
    support::review(request, &auth, &up.id, &choices).await
}

/// Scenario: I rename the new table
#[tokio::test]
#[serial]
async fn i_rename_the_new_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let choices = ImportChoices {
            module_id: Some(1),
            table_name: Some("Vendors".into()),
            ..Default::default()
        };
        let review =
            review_as_siraj(&request, "suppliers.xlsx", workbooks::suppliers(3), choices).await;
        assert_eq!(review.destination.table_name, "Vendors");
    })
    .await;
}

/// Scenario: I choose another module
#[tokio::test]
#[serial]
async fn i_choose_another_module() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let choices = ImportChoices {
            module_id: Some(2),
            ..Default::default()
        };
        let review =
            review_as_siraj(&request, "suppliers.xlsx", workbooks::suppliers(3), choices).await;
        assert_eq!(review.destination.module.name, "Sales");
    })
    .await;
}

fn price_list() -> Vec<u8> {
    workbooks::table(
        &["Code", "Name", "Price"],
        vec![vec![t("P-101"), t("Bolt"), t("12")]],
    )
}

/// Scenario: An existing table is chosen
#[tokio::test]
#[serial]
async fn an_existing_table_is_chosen() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        support::make_table(
            &ctx,
            1,
            "Products",
            &["Code", "Name", "Price"],
            Some("Code"),
            Some("Name"),
            &[],
        )
        .await;
        let review = review_as_siraj(
            &request,
            "prices.xlsx",
            price_list(),
            ImportChoices {
                module_id: Some(1),
                ..Default::default()
            },
        )
        .await;
        assert_eq!(review.destination.kind, "existing");
        assert_eq!(
            review.destination.table.as_ref().map(|t| t.name.as_str()),
            Some("Products")
        );
    })
    .await;
}

/// Scenario: I choose a new table instead
#[tokio::test]
#[serial]
async fn i_choose_a_new_table_instead() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        support::make_table(
            &ctx,
            1,
            "Products",
            &["Code", "Name", "Price"],
            Some("Code"),
            Some("Name"),
            &[],
        )
        .await;
        let choices = ImportChoices {
            module_id: Some(1),
            destination: Some(DestinationChoice::New),
            ..Default::default()
        };
        let review = review_as_siraj(&request, "prices.xlsx", price_list(), choices).await;
        assert_eq!(review.destination.kind, "new");
        assert_eq!(review.destination.table_name, "Prices");
    })
    .await;
}

/// Scenario: The same module ranks first
#[tokio::test]
#[serial]
async fn the_same_module_ranks_first() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        support::make_table(
            &ctx,
            2,
            "Price list",
            &["Code", "Name", "Price"],
            Some("Code"),
            None,
            &[],
        )
        .await;
        support::make_table(
            &ctx,
            1,
            "Price list",
            &["Code", "Name", "Price"],
            Some("Code"),
            None,
            &[],
        )
        .await;
        let review = review_as_siraj(
            &request,
            "prices.xlsx",
            price_list(),
            ImportChoices {
                module_id: Some(1),
                ..Default::default()
            },
        )
        .await;
        let ranked: Vec<(&str, &str)> = review
            .destination
            .candidates
            .iter()
            .map(|c| (c.module.as_str(), c.name.as_str()))
            .collect();
        assert_eq!(
            ranked,
            [("Purchasing", "Price list"), ("Sales", "Price list")]
        );
        assert_eq!(
            review.destination.table.as_ref().map(|t| t.module.as_str()),
            Some("Purchasing")
        );
    })
    .await;
}

/// Scenario: I search for a table
#[tokio::test]
#[serial]
async fn i_search_for_a_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let a =
            support::make_table(&ctx, 1, "Spare parts", &["Code"], Some("Code"), None, &[]).await;
        let b =
            support::make_table(&ctx, 2, "Old spares", &["Code"], Some("Code"), None, &[]).await;
        let c =
            support::make_table(&ctx, 2, "Spare bins", &["Code"], Some("Code"), None, &[]).await;
        support::make_table(&ctx, 1, "Suppliers", &["Code"], Some("Code"), None, &[]).await;
        // Asha can add to two of the spare tables, and only view the third.
        support::grant(&ctx, a, 2, true, false, false).await;
        support::grant(&ctx, b, 2, false, true, false).await;
        support::grant(&ctx, c, 2, false, false, false).await;
        let asha = support::sign_in(&request, "asha@example.com").await;
        let found: Vec<serde_json::Value> = request
            .get("/api/tables?search=spare")
            .add_header(asha.0, asha.1)
            .await
            .json();
        let mut names: Vec<&str> = found.iter().map(|t| t["name"].as_str().unwrap()).collect();
        names.sort_unstable();
        assert_eq!(names, ["Old spares", "Spare parts"]);
    })
    .await;
}

/// Scenario: The name is taken
#[tokio::test]
#[serial]
async fn the_name_is_taken() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        support::make_table(&ctx, 1, "Suppliers", &["Tax id"], Some("Tax id"), None, &[]).await;
        let choices = ImportChoices {
            module_id: Some(1),
            destination: Some(DestinationChoice::New),
            table_name: Some("Suppliers".into()),
            ..Default::default()
        };
        let review =
            review_as_siraj(&request, "suppliers.xlsx", workbooks::suppliers(3), choices).await;
        assert_eq!(
            review.destination.name_problem.as_deref(),
            Some("Purchasing already has a table called Suppliers.")
        );
        assert!(!review.can_import);
        assert_eq!(
            review.destination.existing_offer.map(|t| t.name).as_deref(),
            Some("Suppliers")
        );
    })
    .await;
}
