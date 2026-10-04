use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, ImportChoices},
    models::spreadsheet_import::suggest::suggest,
    spreadsheet::cell_values::ColumnType,
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{
    self,
    workbooks::{self, serial, t, C},
};

fn suggested(cells: Vec<C>) -> (ColumnType, String) {
    let sheet = support::sheet(workbooks::one_sheet(
        cells.into_iter().map(|c| vec![c]).collect(),
    ));
    let cells: Vec<_> = sheet.rows.iter().filter_map(|r| r.cell(0)).collect();
    let s = suggest(&cells);
    (s.kind, s.reason)
}

fn times<T: Clone>(items: &[T], n: usize) -> Vec<T> {
    items
        .iter()
        .flat_map(|i| std::iter::repeat_n(i.clone(), n))
        .collect()
}

/// Scenario: Each suggested type
#[test]
fn each_suggested_type() {
    let expect = |cells: Vec<C>, kind: ColumnType, reason: &str| {
        assert_eq!(suggested(cells), (kind, reason.to_string()));
    };
    expect(
        vec![t("Yes"), t("No"), t("Yes")],
        ColumnType::YesNo,
        "Only yes and no values",
    );
    expect(
        vec![
            C::NumF(0.125, "0.0%"),
            C::NumF(0.08, "0%"),
            C::NumF(0.1, "0%"),
        ],
        ColumnType::Percent,
        "Percent cells",
    );
    expect(
        vec![
            C::NumF(1200.0, "[$₹-4009]#,##0.00"),
            C::NumF(850.0, "[$₹-4009]#,##0.00"),
        ],
        ColumnType::Currency,
        "Currency cells",
    );
    expect(
        vec![t("+91 98000 40001"), t("9800040002")],
        ColumnType::Phone,
        "Phone numbers",
    );
    expect(
        vec![C::Num(4.0), C::Num(5.0), C::Num(3.0)],
        ColumnType::WholeNumber,
        "Whole numbers",
    );
    expect(
        vec![C::Num(2.5), C::Num(3.75)],
        ColumnType::Number,
        "Numbers",
    );
    expect(
        vec![C::NumF(serial(2026, 3, 1, 9, 15, 0.0), "dd/mm/yyyy hh:mm")],
        ColumnType::DateTime,
        "Dates with times",
    );
    expect(
        vec![C::NumF(serial(2024, 6, 14, 0, 0, 0.0), "dd/mm/yyyy")],
        ColumnType::Date,
        "Dates",
    );
    expect(vec![t("a@acme.in")], ColumnType::Email, "Email addresses");
    expect(
        vec![t("acme.in"), t("https://kovai.in")],
        ColumnType::Url,
        "Web addresses",
    );
    expect(
        times(&[t("Red, Blue"), t("Blue"), t("Red, Green")], 5),
        ColumnType::MultipleChoice,
        "3 different values",
    );
    expect(
        times(&[t("Chennai"), t("Mumbai"), t("Pune")], 5),
        ColumnType::SingleChoice,
        "3 different values",
    );
    expect(vec![t("Acme Traders")], ColumnType::Text, "Text");
    // "Fewer than a quarter": 4 values over 16 rows is a quarter, so Text.
    expect(
        times(&[t("A1"), t("B2"), t("C3"), t("D4")], 4),
        ColumnType::Text,
        "Text",
    );
}

fn rating_column(values: Vec<C>) -> Vec<u8> {
    workbooks::table(&["Rating"], values.into_iter().map(|v| vec![v]).collect())
}

async fn review_first_column(
    request: &loco_rs::TestServer,
    bytes: Vec<u8>,
    choices: ImportChoices,
) -> featherbase::dtos::imports::ColumnView {
    let auth = support::siraj(request).await;
    let up = support::upload(request, &auth, "suppliers.xlsx", bytes)
        .await
        .unwrap();
    support::review(request, &auth, &up.id, &choices)
        .await
        .columns[0]
        .clone()
}

/// Scenario: A few values don't fit
#[tokio::test]
#[serial]
async fn a_few_values_dont_fit() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let mut values: Vec<C> = (0..38).map(|i| C::Num(f64::from(i % 5 + 1))).collect();
        values.insert(16, t("n/a"));
        values.insert(30, t("n/a"));
        let column =
            review_first_column(&request, rating_column(values), ImportChoices::default()).await;
        assert_eq!(
            (column.col_type.as_str(), column.fit_text.as_str()),
            ("Whole number", "2 of 40 don't fit")
        );
    })
    .await;
}

/// Scenario: Mostly numbers
#[tokio::test]
#[serial]
async fn mostly_numbers() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let mut values: Vec<C> = (0..17).map(|i| C::Num(f64::from(i % 5 + 1))).collect();
        values.extend([t("n/a"), t("n/a"), t("twelve")]);
        let column =
            review_first_column(&request, rating_column(values), ImportChoices::default()).await;
        assert_eq!(column.col_type, "Whole number");
        assert_eq!(column.type_reason, "Mostly whole numbers");
        assert_eq!(column.fit_text, "3 of 20 don't fit");
    })
    .await;
}

/// Scenario: Only formulas without values
#[test]
fn only_formulas_without_values() {
    let bytes = workbooks::one_sheet(vec![
        vec![C::Formula("=B1*2", "")],
        vec![C::Formula("=B2*2", "")],
    ]);
    let sheet = support::sheet(workbooks::without_formula_values(&bytes, &["A1", "A2"]));
    let cells: Vec<_> = sheet.rows.iter().filter_map(|r| r.cell(0)).collect();
    let s = suggest(&cells);
    assert_eq!(
        (s.kind, s.reason.as_str()),
        (ColumnType::Text, "No saved values")
    );
}

/// Scenario: Codes with leading zeros
#[test]
fn codes_with_leading_zeros() {
    assert_eq!(
        suggested(vec![t("00042"), t("00105"), t("00731")]).0,
        ColumnType::Text
    );
}

/// Scenario: Phone numbers as plain digits
#[test]
fn phone_numbers_as_plain_digits() {
    let cells = vec![
        C::Num(9_800_040_001.0),
        C::Num(9_800_040_002.0),
        C::Num(9_800_040_003.0),
    ];
    assert_eq!(suggested(cells).0, ColumnType::Phone);
}

/// Scenario: One long value
#[test]
fn one_long_value() {
    let mut cells: Vec<C> = (0..39).map(|i| t(&format!("note {i}"))).collect();
    cells.push(t(&"x".repeat(300)));
    assert_eq!(suggested(cells).0, ColumnType::LongText);
}

fn six_cities() -> Vec<u8> {
    let cities = ["Chennai", "Mumbai", "Pune", "Delhi", "Kochi", "Madurai"];
    let rows = (0..40).map(|i| vec![t(cities[i % 6])]).collect();
    workbooks::table(&["City"], rows)
}

/// Scenario: Why a type was suggested
#[tokio::test]
#[serial]
async fn why_a_type_was_suggested() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let column = review_first_column(&request, six_cities(), ImportChoices::default()).await;
        assert_eq!(
            (column.col_type.as_str(), column.type_reason.as_str()),
            ("Single choice", "6 different values")
        );
    })
    .await;
}

/// Scenario: A type I chose
#[tokio::test]
#[serial]
async fn a_type_i_chose() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let choices = ImportChoices {
            columns: vec![ColumnChoice {
                position: 0,
                col_type: Some("Text".into()),
                ..Default::default()
            }],
            ..Default::default()
        };
        let column = review_first_column(&request, six_cities(), choices).await;
        assert_eq!(
            (column.col_type.as_str(), column.type_reason.as_str()),
            ("Text", "Chosen by you")
        );
    })
    .await;
}
