use chrono::{NaiveDate, TimeZone, Utc};
use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, ImportChoices},
    spreadsheet::{
        cell_values::{self, ColumnType, Reading, ReadingChoices, Value},
        formats::TimePrecision,
    },
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{column_for, stored_and_shown};
use crate::support::{
    self,
    workbooks::{self, serial, C},
};

fn ist(y: i32, m: u32, d: u32, h: u32, mi: u32, s: u32, ms: u32) -> Value {
    let local = NaiveDate::from_ymd_opt(y, m, d)
        .unwrap()
        .and_hms_milli_opt(h, mi, s, ms)
        .unwrap();
    Value::Instant(
        chrono_tz::Asia::Kolkata
            .from_local_datetime(&local)
            .unwrap()
            .with_timezone(&Utc),
    )
}

fn date_sheet() -> featherbase::spreadsheet::Sheet {
    support::sheet(workbooks::one_sheet(vec![
        vec![C::NumF(serial(2024, 6, 14, 0, 0, 0.0), "dd/mm/yyyy")],
        vec![C::NumF(
            serial(2024, 6, 14, 9, 45, 7.25),
            "dd/mm/yyyy hh:mm",
        )],
        vec![C::NumF(
            serial(2026, 3, 1, 9, 14, 59.9999),
            "dd/mm/yyyy hh:mm",
        )],
        vec![C::NumF(serial(2024, 6, 14, 9, 45, 0.0), "dd/mm/yyyy hh:mm")],
        vec![C::NumF(serial(2024, 6, 14, 0, 0, 0.0), "dd/mm/yyyy hh:mm")],
    ]))
}

/// Scenario: Each date and time case
#[test]
fn each_date_and_time_case() {
    let sheet = date_sheet();
    let cell = |row: usize| sheet.rows[row].cell(0).expect("cell").clone();
    let case = |kind: ColumnType, row: usize| {
        let c = cell(row);
        stored_and_shown(&c, &column_for(kind, &[&c]))
    };
    let june_14 = Value::Date(NaiveDate::from_ymd_opt(2024, 6, 14).unwrap());

    assert_eq!(
        case(ColumnType::Date, 0),
        Some((june_14.clone(), "14/06/2024".into()))
    );
    assert_eq!(
        case(ColumnType::DateTime, 1),
        Some((ist(2024, 6, 14, 9, 45, 7, 250), "14/06/2024 09:45".into()))
    );
    assert_eq!(
        case(ColumnType::DateTime, 2),
        Some((ist(2026, 3, 1, 9, 15, 0, 0), "01/03/2026 09:15".into()))
    );
    assert_eq!(
        case(ColumnType::Date, 3),
        None,
        "a time that isn't midnight"
    );
    assert_eq!(
        case(ColumnType::Date, 4),
        Some((june_14, "14/06/2024".into()))
    );
}

/// Scenario: I show seconds
#[test]
fn i_show_seconds() {
    let sheet = date_sheet();
    let c = sheet.rows[1].cell(0).unwrap();
    let mut column = column_for(ColumnType::DateTime, &[c]);
    column.time_shown_to = TimePrecision::Seconds;
    assert_eq!(
        stored_and_shown(c, &column).map(|(_, shown)| shown),
        Some("14/06/2024 09:45:07".into())
    );
}

/// Scenario: I change the time zone
#[test]
fn i_change_the_time_zone() {
    let sheet = support::sheet(workbooks::one_sheet(vec![vec![C::NumF(
        serial(2026, 3, 1, 9, 15, 0.0),
        "dd/mm/yyyy hh:mm",
    )]]));
    let c = sheet.rows[0].cell(0).unwrap();
    let column = column_for(ColumnType::DateTime, &[c]);
    let utc = ReadingChoices {
        time_zone: chrono_tz::UTC,
        ..ReadingChoices::default()
    };
    assert_eq!(
        cell_values::read(Some(c), &column, &utc, &cell_values::NoLinks),
        Reading::Fits {
            value: Value::Instant(Utc.with_ymd_and_hms(2026, 3, 1, 9, 15, 0).unwrap()),
            tidy: None
        }
    );
}

fn times_to_the_minute() -> Vec<u8> {
    workbooks::table(
        &["Delivered"],
        vec![
            vec![C::NumF(
                serial(2024, 6, 14, 9, 45, 7.25),
                "dd/mm/yyyy hh:mm",
            )],
            vec![C::NumF(serial(2024, 6, 15, 10, 5, 0.0), "dd/mm/yyyy hh:mm")],
            vec![C::NumF(
                serial(2024, 6, 16, 11, 0, 0.0),
                "dd/mm/yyyy hh:mm:ss",
            )],
        ],
    )
}

async fn review_of(
    request: &loco_rs::TestServer,
    choices: ImportChoices,
) -> featherbase::dtos::imports::ColumnView {
    let auth = support::siraj(request).await;
    let up = support::upload(request, &auth, "deliveries.xlsx", times_to_the_minute())
        .await
        .unwrap();
    support::review(request, &auth, &up.id, &choices)
        .await
        .columns[0]
        .clone()
}

/// Scenario: How precisely times are shown
#[tokio::test]
#[serial]
async fn how_precisely_times_are_shown() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let column = review_of(&request, ImportChoices::default()).await;
        assert_eq!(column.col_type, "Date & time");
        assert!(
            column
                .notes
                .iter()
                .any(|n| n.text == "Shown to the minute, as most cells show"
                    && n.action_label.as_deref() == Some("Change")),
            "{:?}",
            column.notes
        );
    })
    .await;
}

/// Scenario: I see my time zone
#[tokio::test]
#[serial]
async fn i_see_my_time_zone() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let column = review_of(&request, ImportChoices::default()).await;
        assert!(
            column
                .notes
                .iter()
                .any(|n| n.text == "Times read as India Standard Time"
                    && n.action_label.as_deref() == Some("Change")),
            "{:?}",
            column.notes
        );
        let utc = review_of(
            &request,
            ImportChoices {
                columns: vec![ColumnChoice {
                    position: 0,
                    time_zone: Some("UTC".into()),
                    ..Default::default()
                }],
                ..Default::default()
            },
        )
        .await;
        assert!(
            utc.notes.iter().any(|n| n.text == "Times read as UTC"),
            "{:?}",
            utc.notes
        );
    })
    .await;
}
