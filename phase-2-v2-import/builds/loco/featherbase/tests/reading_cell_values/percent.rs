use std::str::FromStr;

use bigdecimal::BigDecimal;
use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, ImportChoices},
    spreadsheet::{
        cell_values::{self, ColumnType, Reading, ReadingChoices, Value},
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

fn pct(s: &str) -> Value {
    Value::Decimal(BigDecimal::from_str(s).unwrap())
}

/// Scenario: Each Percent case
#[test]
fn each_percent_case() {
    let sheet = support::sheet(workbooks::one_sheet(vec![
        vec![C::NumF(0.125, "0.0%")],
        vec![C::NumF(0.125, "0.00%")],
        vec![C::NumF(0.125, "0%")],
        vec![C::Num(12.5)],
        vec![t("12.5%")],
        vec![t("n/a")],
    ]));
    let cell = |row: usize| sheet.rows[row].cell(0).expect("cell").clone();
    let case = |row: usize| {
        let c = cell(row);
        stored_and_shown(&c, &column_for(ColumnType::Percent, &[&c]))
    };
    assert_eq!(case(0), Some((pct("12.5"), "12.5%".into())));
    assert_eq!(case(1), Some((pct("12.5"), "12.50%".into())));
    assert_eq!(case(2), Some((pct("12.5"), "13%".into())));
    assert_eq!(case(3), Some((pct("12.5"), "12.5%".into())));
    assert_eq!(case(4), Some((pct("12.5"), "12.5%".into())));
    assert_eq!(case(5), None, "n/a isn't a percentage");
}

/// Scenario: I read them as fractions
#[test]
fn i_read_them_as_fractions() {
    let column = column_for(ColumnType::Percent, &[]);
    let fractions = ReadingChoices {
        percent_fractions: true,
        ..ReadingChoices::default()
    };
    let cell = support::sheet(workbooks::one_sheet(vec![vec![C::Num(0.125)]])).rows[0]
        .cell(0)
        .unwrap()
        .clone();
    let Reading::Fits { value, .. } = cell_values::read(Some(&cell), &column, &fractions, &cell_values::NoLinks) else {
        panic!("0.125 fits");
    };
    assert_eq!(value, pct("12.5"));
    assert_eq!(
        cell_values::display(&value, &column, chrono_tz::UTC),
        "12.5%"
    );
    let _ = Cell::text("unused");
}

/// Scenario: I see how plain numbers were read
#[tokio::test]
#[serial]
async fn i_see_how_plain_numbers_were_read() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = vec![vec![C::Num(12.5)], vec![C::Num(8.0)], vec![C::Num(10.0)]];
        let up = support::upload(
            &request,
            &auth,
            "discounts.xlsx",
            workbooks::table(&["Discount"], rows),
        )
        .await
        .unwrap();
        let choices = ImportChoices {
            columns: vec![ColumnChoice {
                position: 0,
                col_type: Some("Percent".into()),
                ..Default::default()
            }],
            ..Default::default()
        };
        let review = support::review(&request, &auth, &up.id, &choices).await;
        let discount = &review.columns[0];
        assert!(
            discount.notes.iter().any(|n| n.text
                == "Plain numbers read as percentages (12.5 = 12.5%)"
                && n.action_label.as_deref() == Some("Read as fractions")),
            "{:?}",
            discount.notes
        );
        assert_eq!(discount.samples[0], "12.5%");
    })
    .await;
}
