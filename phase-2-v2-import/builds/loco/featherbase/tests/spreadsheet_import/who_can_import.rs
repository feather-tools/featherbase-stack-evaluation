use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, DestinationChoice, ImportChoices},
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::existing::{self, into};
use crate::support::{
    self,
    workbooks::{self, t, C},
};

fn prices() -> Vec<u8> {
    workbooks::table(&["Code", "Price", "Notes"], vec![vec![t("P-101"), C::Num(1.0), t("cheap")]])
}

/// Products made by Siraj; Sam gets the rights given.
async fn products_for_sam(request: &loco_rs::TestServer, ctx: &loco_rs::app::AppContext, add: bool, edit: bool) -> (i64, existing::Auth) {
    let siraj = support::siraj(request).await;
    let table = existing::products(request, &siraj).await;
    support::grant(ctx, table, 3, add, edit, false).await;
    (table, support::sign_in(request, "sam@example.com").await)
}

/// Scenario: View only
#[tokio::test]
#[serial]
async fn view_only() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (table, sam) = products_for_sam(&request, &ctx, false, false).await;
        let (_, review) = existing::review(&request, &sam, "prices.xlsx", prices(), &ImportChoices::default()).await;
        assert!(review.destination.candidates.iter().all(|c| c.id != table), "Products isn't offered");
        let (_, review) = existing::review(&request, &sam, "prices.xlsx", prices(), &into(table, vec![])).await;
        assert_eq!(review.destination.kind, "new", "not even when asked for");
    })
    .await;
}

/// Scenario: Can't change columns
#[tokio::test]
#[serial]
async fn cant_change_columns() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (table, sam) = products_for_sam(&request, &ctx, true, false).await;
        let add = into(table, vec![ColumnChoice { position: 2, add_column: Some(true), ..Default::default() }]);
        let (_, review) = existing::review(&request, &sam, "prices.xlsx", prices(), &add).await;
        assert!(!review.can_add_columns, "\"Add as a new column\" isn't offered");
        let notes = &review.columns[2];
        assert!(notes.skipped && !notes.added, "Notes can only be skipped");
    })
    .await;
}

/// Scenario: Can't create tables
#[tokio::test]
#[serial]
async fn cant_create_tables() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let sam = support::sign_in(&request, "sam@example.com").await;
        let choices = ImportChoices { module_id: Some(1), destination: Some(DestinationChoice::New), ..Default::default() };
        let (_, review) = existing::review(&request, &sam, "suppliers.xlsx", workbooks::suppliers(3), &choices).await;
        assert!(!review.destination.new_offered, "\"A new table\" isn't offered in Purchasing");
        assert!(!review.can_import);
        let asha = support::sign_in(&request, "asha@example.com").await;
        let (_, review) = existing::review(&request, &asha, "suppliers.xlsx", workbooks::suppliers(3), &choices).await;
        assert!(review.destination.new_offered, "Asha can create tables in Purchasing");
    })
    .await;
}

/// Scenario: Edit but not add
#[tokio::test]
#[serial]
async fn edit_but_not_add() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (table, sam) = products_for_sam(&request, &ctx, false, true).await;
        let (_, review) = existing::review(&request, &sam, "prices.xlsx", prices(), &into(table, vec![])).await;
        let offered: Vec<&str> = review.mode.as_ref().unwrap().offered.iter().map(|m| m.mode.as_str()).collect();
        assert_eq!(offered, ["update"]);
    })
    .await;
}

/// Scenario: No right to edit
#[tokio::test]
#[serial]
async fn no_right_to_edit() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (table, sam) = products_for_sam(&request, &ctx, true, false).await;
        let (_, review) = existing::review(&request, &sam, "prices.xlsx", prices(), &into(table, vec![])).await;
        let m = review.mode.as_ref().unwrap();
        let offered: Vec<&str> = m.offered.iter().map(|m| m.mode.as_str()).collect();
        assert_eq!((offered, m.mode.as_str()), (vec!["add"], "add"));
    })
    .await;
}

/// Scenario: I own the table I create
#[tokio::test]
#[serial]
async fn i_own_the_table_i_create() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let asha = support::sign_in(&request, "asha@example.com").await;
        let table = existing::new_table(&request, &asha, "suppliers.xlsx", workbooks::suppliers(3), vec![]).await;
        let view: featherbase::dtos::tables::TableView =
            request.get(&format!("/api/tables/{table}")).add_header(asha.0.clone(), asha.1.clone()).await.json();
        assert!(view.can_remove, "the owner may remove it");
        let siraj = support::siraj(&request).await;
        let line = &super::see_past_imports::history(&request, &siraj, table).await[0];
        assert_eq!(line.who, "Asha");
        let sam = support::sign_in(&request, "sam@example.com").await;
        let status = request.get(&format!("/api/tables/{table}")).add_header(sam.0.clone(), sam.1.clone()).await.status_code();
        assert_eq!(status, 404, "nobody else has rights on it");
    })
    .await;
}

/// Someone who may add to a table but not create tables can still start
/// an import from its module ("Import a file…" is offered there).
#[tokio::test]
#[serial]
async fn adding_to_a_table_is_enough_to_start_an_import() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (_, sam) = products_for_sam(&request, &ctx, true, false).await;
        let modules: Vec<featherbase::dtos::tables::ModuleView> =
            request.get("/api/modules").add_header(sam.0.clone(), sam.1.clone()).await.json();
        let purchasing = modules.iter().find(|m| m.name == "Purchasing").unwrap();
        assert_eq!((purchasing.can_create_tables, purchasing.can_import), (false, true));
        let sales = modules.iter().find(|m| m.name == "Sales").unwrap();
        assert!(!sales.can_import);
    })
    .await;
}
