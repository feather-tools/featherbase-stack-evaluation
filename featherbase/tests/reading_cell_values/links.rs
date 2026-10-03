use featherbase::{
    app::App,
    models::{spreadsheet_import::links::LinkIndex, table_design::TableDef},
    spreadsheet::{
        cell_values::{self, ColumnSpec, ColumnType, Reading, ReadingChoices, Reason, Value},
        Cell,
    },
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support;

async fn read(ctx: &loco_rs::app::AppContext, table: i64, value: &str) -> Reading {
    let target = TableDef::load(&ctx.db, table).await.unwrap();
    let index = LinkIndex::load(&ctx.db, &target, [value]).await.unwrap();
    let column = ColumnSpec {
        link_to: Some(table),
        ..ColumnSpec::of(ColumnType::Link)
    };
    cell_values::read_link(
        Some(&Cell::text(value)),
        &column,
        &ReadingChoices::default(),
        &index,
    )
}

/// Scenario: Each link case
#[tokio::test]
#[serial]
async fn each_link_case() {
    let boot = boot_test::<App>().await.unwrap();
    seed::<App>(&boot.app_context).await.unwrap();
    let ctx = &boot.app_context;
    let products = support::make_table(
        ctx,
        1,
        "Products",
        &["Code", "Name"],
        Some("Code"),
        Some("Name"),
        &[
            &["P-104", "Bolt"],
            &["P-200", "Widget"],
            &["P-300", "P-104"],
        ],
    )
    .await;
    let no_key = support::make_table(
        ctx,
        1,
        "Vendors",
        &["Name"],
        None,
        Some("Name"),
        &[&["Acme"], &["Acme"]],
    )
    .await;
    let parts: Vec<[String; 2]> = (1..=12)
        .map(|i| [format!("C{i}"), format!("N{i}")])
        .collect();
    let part_rows: Vec<[&str; 2]> = parts
        .iter()
        .map(|r| [r[0].as_str(), r[1].as_str()])
        .collect();
    let part_slices: Vec<&[&str]> = part_rows.iter().map(|r| &r[..]).collect();
    let by_id = support::make_table(
        ctx,
        1,
        "Parts",
        &["Code", "Name"],
        Some("Code"),
        Some("Name"),
        &part_slices,
    )
    .await;

    let link = |r: Reading| match r {
        Reading::Fits {
            value: Value::Link(id),
            ..
        } => Some(id),
        _ => None,
    };
    assert_eq!(
        link(read(ctx, products, "P-104").await),
        Some(1),
        "key column Code"
    );
    assert_eq!(
        link(read(ctx, products, "p-104").await),
        Some(1),
        "ignoring letter case"
    );
    assert_eq!(
        link(read(ctx, products, "Widget").await),
        Some(2),
        "then the display column"
    );
    assert_eq!(
        read(ctx, no_key, "Acme").await,
        Reading::DoesNotFit(Reason::SeveralMatches {
            table: "Vendors".into()
        })
    );
    assert_eq!(
        link(read(ctx, products, "P-104").await),
        Some(1),
        "the key wins over another's name"
    );
    assert_eq!(
        read(ctx, by_id, "12").await,
        Reading::DoesNotFit(Reason::NoMatch {
            table: "Parts".into()
        }),
        "never by id"
    );
}
