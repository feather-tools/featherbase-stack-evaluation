use std::str::FromStr;

use bigdecimal::BigDecimal;
use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, ImportChoices},
    spreadsheet::{
        cell_values::{ColumnType, Decimals, Value},
        formats::Currency,
        Cell,
    },
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{column_for, stored_and_shown};
use crate::support::{
    self,
    workbooks::{self, t, C},
};

const RUPEES: &str = "[$₹-4009]#,##0.00";
const DOLLARS: &str = "\"$\"#,##0.00";

fn dec(s: &str) -> Value {
    Value::Decimal(BigDecimal::from_str(s).unwrap())
}

/// Scenario: Each number and currency case
#[test]
fn each_number_and_currency_case() {
    let sheet = support::sheet(workbooks::one_sheet(vec![
        vec![C::Num(4.0)],
        vec![C::NumF(3.5, "0")],
        vec![t("42")],
        vec![t("twelve")],
        vec![C::NumF(12.345, "0.00")],
        vec![C::Formula("=0.1+0.2", "0.30000000000000004")],
        vec![C::Num(1.23e-16)],
        vec![C::NumF(1234.5, RUPEES)],
        vec![C::NumF(12.345, RUPEES)],
        vec![C::NumF(50.0, DOLLARS)],
    ]));
    let cell = |row: usize| sheet.rows[row].cell(0).expect("cell").clone();
    let case = |kind: ColumnType, c: &Cell| stored_and_shown(c, &column_for(kind, &[c]));

    assert_eq!(
        case(ColumnType::WholeNumber, &cell(0)),
        Some((Value::Whole(4), "4".into()))
    );
    assert_eq!(
        case(ColumnType::WholeNumber, &cell(1)),
        None,
        "3.5 has decimals"
    );
    assert_eq!(
        case(ColumnType::WholeNumber, &cell(2)),
        Some((Value::Whole(42), "42".into()))
    );
    assert_eq!(
        case(ColumnType::Number, &cell(3)),
        None,
        "twelve isn't a number"
    );
    assert_eq!(
        case(ColumnType::Number, &cell(4)),
        Some((dec("12.345"), "12.35".into()))
    );
    assert_eq!(
        case(ColumnType::Number, &cell(5)),
        Some((dec("0.3"), "0.3".into()))
    );
    assert_eq!(
        case(ColumnType::Number, &cell(6)),
        Some((dec("1.23E-16"), "1.23E-16".into()))
    );
    assert_eq!(
        case(ColumnType::Currency, &cell(7)),
        Some((dec("1234.50"), "₹1,234.50".into()))
    );
    assert_eq!(
        case(ColumnType::Currency, &cell(8)),
        None,
        "too many decimals for ₹"
    );
    let rupee_column = column_for(ColumnType::Currency, &[&cell(7)]);
    assert_eq!(
        stored_and_shown(&cell(9), &rupee_column),
        None,
        "$50.00 into ₹"
    );
}

/// Scenario: Rs means rupees
#[test]
fn rs_means_rupees() {
    let sheet = support::sheet(workbooks::one_sheet(vec![vec![C::NumF(1.0, RUPEES)]]));
    let column = column_for(ColumnType::Currency, &[sheet.rows[0].cell(0).unwrap()]);
    assert_eq!(column.currency, Some(Currency::Rupee));
    assert_eq!(
        stored_and_shown(&Cell::text("Rs 1,200"), &column),
        Some((dec("1200.00"), "₹1,200.00".into()))
    );
}

async fn review_of(
    request: &loco_rs::TestServer,
    bytes: Vec<u8>,
    choices: ImportChoices,
) -> featherbase::dtos::imports::Review {
    let auth = support::siraj(request).await;
    let up = support::upload(request, &auth, "prices.xlsx", bytes)
        .await
        .unwrap();
    support::review(request, &auth, &up.id, &choices).await
}

fn mostly_two_decimals() -> Vec<u8> {
    let mut rows: Vec<Vec<C>> = (0..30)
        .map(|i| vec![C::NumF(1.25 + f64::from(i), "0.00")])
        .collect();
    rows.extend((0..10).map(|i| vec![C::NumF(f64::from(i), "0")]));
    rows.push(vec![C::NumF(12.345, "0.00")]);
    workbooks::table(&["Price"], rows)
}

/// Scenario: The most common format
#[tokio::test]
#[serial]
async fn the_most_common_format() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let review = review_of(&request, mostly_two_decimals(), ImportChoices::default()).await;
        let price = &review.columns[0];
        assert_eq!(price.col_type, "Number");
        assert_eq!(price.decimals, Decimals::Places(2));
        assert!(
            price
                .notes
                .iter()
                .any(|n| n.text == "2 decimal places, as most cells show"),
            "{:?}",
            price.notes
        );
    })
    .await;
}

/// Scenario: I change the decimal places
#[tokio::test]
#[serial]
async fn i_change_the_decimal_places() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let choices = ImportChoices {
            columns: vec![ColumnChoice {
                position: 0,
                decimals: Some(Decimals::Places(3)),
                ..Default::default()
            }],
            ..Default::default()
        };
        let mut rows = vec![vec![C::NumF(12.345, "0.00")]];
        rows.extend((0..5).map(|i| vec![C::NumF(1.25 + f64::from(i), "0.00")]));
        let review = review_of(&request, workbooks::table(&["Price"], rows), choices).await;
        let price = &review.columns[0];
        assert_eq!(price.samples[0], "12.345");
        assert!(
            price.notes.iter().any(|n| n.text == "3 decimal places"),
            "{:?}",
            price.notes
        );
    })
    .await;
}

/// Scenario: Cells in General format
#[tokio::test]
#[serial]
async fn cells_in_general_format() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let rows = vec![
            vec![C::Num(12.5)],
            vec![C::Num(1.23e-16)],
            vec![C::Num(3.75)],
        ];
        let review = review_of(
            &request,
            workbooks::table(&["Weight"], rows),
            ImportChoices::default(),
        )
        .await;
        let weight = &review.columns[0];
        assert_eq!(weight.col_type, "Number");
        assert_eq!(weight.decimals, Decimals::General);
        assert_eq!(
            weight.samples[..2],
            ["12.5".to_string(), "1.23E-16".to_string()]
        );
    })
    .await;
}

fn rupees_and_two_dollars() -> Vec<u8> {
    let mut rows: Vec<Vec<C>> = (0..30)
        .map(|i| vec![C::NumF(100.0 + f64::from(i), RUPEES)])
        .collect();
    rows.push(vec![C::NumF(50.0, DOLLARS)]);
    rows.push(vec![C::NumF(60.0, DOLLARS)]);
    workbooks::table(&["Price"], rows)
}

/// Scenario: The most common currency
#[tokio::test]
#[serial]
async fn the_most_common_currency() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let review = review_of(&request, rupees_and_two_dollars(), ImportChoices::default()).await;
        let price = &review.columns[0];
        assert_eq!(price.col_type, "Currency");
        assert!(
            price
                .notes
                .iter()
                .any(|n| n.text == "₹, as most cells show"),
            "{:?}",
            price.notes
        );
        assert_eq!(price.fit_text, "2 of 32 don't fit");
        assert!(
            review
                .preview
                .groups
                .contains(&"Price: is in $, not ₹ (2)".to_string()),
            "{:?}",
            review.preview.groups
        );
    })
    .await;
}

/// Scenario: I change the currency
#[tokio::test]
#[serial]
async fn i_change_the_currency() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let choices = ImportChoices {
            columns: vec![ColumnChoice {
                position: 0,
                currency: Some(Currency::Dollar),
                ..Default::default()
            }],
            ..Default::default()
        };
        let review = review_of(&request, rupees_and_two_dollars(), choices).await;
        let price = &review.columns[0];
        assert_eq!(price.fit_text, "30 of 32 don't fit");
        assert!(
            review
                .preview
                .groups
                .contains(&"Price: is in ₹, not $ (30)".to_string()),
            "{:?}",
            review.preview.groups
        );
    })
    .await;
}

/// Scenario: A column changed to Currency
#[tokio::test]
#[serial]
async fn a_column_changed_to_currency() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let choices = ImportChoices {
            columns: vec![ColumnChoice {
                position: 0,
                col_type: Some("Currency".into()),
                ..Default::default()
            }],
            ..Default::default()
        };
        let rows = vec![vec![C::Num(100.0)], vec![C::Num(250.5)]];
        let review = review_of(&request, workbooks::table(&["Price"], rows), choices).await;
        let price = &review.columns[0];
        assert_eq!(price.col_type, "Currency");
        assert_eq!(price.currency.as_deref(), Some("₹"));
        assert_eq!(price.decimals, Decimals::Places(2));
        assert_eq!(price.type_reason, "Chosen by you");
    })
    .await;
}
