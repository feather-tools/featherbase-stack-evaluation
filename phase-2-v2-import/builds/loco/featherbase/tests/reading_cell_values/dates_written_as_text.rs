use chrono::NaiveDate;
use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, ImportChoices},
    models::spreadsheet_import::plan::{resolve_new_columns, UserSettings},
    spreadsheet::{
        cell_values::{self, Reading, Value},
        formats::DateOrder,
    },
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{
    self,
    workbooks::{self, t},
};

fn me(order: DateOrder) -> UserSettings {
    UserSettings {
        time_zone: chrono_tz::Asia::Kolkata,
        date_order: order,
        country: "IN".into(),
    }
}

/// The column's order, and what "11/02/2021" (the first cell) is stored as.
fn read_column(texts: &[&str], mine: DateOrder) -> (DateOrder, Vec<Option<Value>>) {
    let rows = texts.iter().map(|s| vec![t(s)]).collect();
    let sheet = support::sheet(workbooks::table(&["Since"], rows));
    let plans = resolve_new_columns(&sheet, Some(1), &[], None, &me(mine));
    let plan = &plans[0];
    let values = sheet.rows[1..]
        .iter()
        .map(
            |r| match cell_values::read(r.cell(0), &plan.spec, &plan.reading, &cell_values::NoLinks) {
                Reading::Fits { value, .. } => Some(value),
                _ => None,
            },
        )
        .collect();
    (plan.reading.text_date_order, values)
}

fn date(y: i32, m: u32, d: u32) -> Option<Value> {
    Some(Value::Date(NaiveDate::from_ymd_opt(y, m, d).unwrap()))
}

/// Scenario: Each text-date case
#[test]
fn each_text_date_case() {
    let (order, v) = read_column(&["11/02/2021", "25/12/2020"], DateOrder::MonthDay);
    assert_eq!(
        (order, v[0].clone()),
        (DateOrder::DayMonth, date(2021, 2, 11))
    );

    let (order, v) = read_column(&["11/02/2021", "12/25/2020"], DateOrder::DayMonth);
    assert_eq!(
        (order, v[0].clone()),
        (DateOrder::MonthDay, date(2021, 11, 2))
    );

    let (order, v) = read_column(&["11/02/2021", "03/04/2021"], DateOrder::DayMonth);
    assert_eq!(
        (order, v[0].clone()),
        (DateOrder::DayMonth, date(2021, 2, 11)),
        "my own order"
    );

    let (order, v) = read_column(
        &["11/02/2021", "25/12/2020", "26/12/2020", "12/25/2020"],
        DateOrder::MonthDay,
    );
    assert_eq!(
        (order, v[0].clone()),
        (DateOrder::DayMonth, date(2021, 2, 11))
    );
    assert_eq!(v[3], None, "12/25/2020 doesn't fit day/month");
}

fn since() -> Vec<u8> {
    workbooks::table(
        &["Since"],
        vec![
            vec![t("11/02/2021")],
            vec![t("25/12/2020")],
            vec![t("03/04/2019")],
        ],
    )
}

/// Scenario: I see the order
#[tokio::test]
#[serial]
async fn i_see_the_order() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "since.xlsx", since())
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        let column = &review.columns[0];
        assert_eq!(column.col_type, "Date");
        assert_eq!(column.date_order.as_deref(), Some("day/month"));
    })
    .await;
}

/// Scenario: I change the order
#[tokio::test]
#[serial]
async fn i_change_the_order() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "since.xlsx", since())
            .await
            .unwrap();
        let choices = ImportChoices {
            columns: vec![ColumnChoice {
                position: 0,
                date_order: Some("month/day".into()),
                ..Default::default()
            }],
            ..Default::default()
        };
        let review = support::review(&request, &auth, &up.id, &choices).await;
        let column = &review.columns[0];
        assert_eq!(column.date_order.as_deref(), Some("month/day"));
        assert_eq!(
            column.samples[0], "11/02/2021",
            "shown month/day: 2 November 2021"
        );
        assert_eq!(
            column
                .dont_fit
                .iter()
                .map(|d| d.value.as_str())
                .collect::<Vec<_>>(),
            ["25/12/2020"]
        );
        assert!(
            review
                .preview
                .groups
                .contains(&"Since: isn't a date in month/day order (1)".to_string()),
            "{:?}",
            review.preview.groups
        );
    })
    .await;
}
