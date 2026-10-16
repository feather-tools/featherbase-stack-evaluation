use featherbase::spreadsheet::{
    cell_values::{
        self, reasons::Problem, ColumnSpec, ColumnType, Reading, ReadingChoices, Reason,
    },
    formats::{Currency, DateOrder},
    Cell,
};

use super::column_for;
use crate::support::{
    self,
    workbooks::{self, t, C},
};

fn reason(cell: &Cell, column: &ColumnSpec, how: &ReadingChoices) -> Reason {
    match cell_values::read(Some(cell), column, how, &cell_values::NoLinks) {
        Reading::DoesNotFit(r) => r,
        other => panic!("expected a misfit, got {other:?}"),
    }
}

/// Scenario: Each reason (the value-type reasons; link, key and unique
/// reasons arrive with their slices)
#[test]
fn each_reason() {
    let how = ReadingChoices::default();
    let col = ColumnSpec::of;
    let cases: Vec<(Reason, &str)> = vec![
        (
            reason(&Cell::text("x".repeat(300)), &col(ColumnType::Text), &how),
            "is longer than 255 characters",
        ),
        (
            reason(&Cell::text("3.5"), &col(ColumnType::WholeNumber), &how),
            "has decimals",
        ),
        (
            reason(&Cell::text("twelve"), &col(ColumnType::WholeNumber), &how),
            "isn't a whole number",
        ),
        (
            reason(&Cell::text("twelve"), &col(ColumnType::Number), &how),
            "isn't a number",
        ),
        (
            reason(
                &Cell::text("₹12.345"),
                &ColumnSpec {
                    currency: Some(Currency::Rupee),
                    ..col(ColumnType::Currency)
                },
                &how,
            ),
            "has more decimals than ₹ allows",
        ),
        (
            reason(&Cell::text("n/a"), &col(ColumnType::Percent), &how),
            "isn't a percentage",
        ),
        (
            reason(&Cell::text("soon"), &col(ColumnType::Date), &how),
            "isn't a date",
        ),
        (
            reason(&Cell::text("12/25/2020"), &col(ColumnType::Date), &how),
            "isn't a date in day/month order",
        ),
        (
            reason(&Cell::text("maybe"), &col(ColumnType::YesNo), &how),
            "isn't yes or no",
        ),
        (
            reason(
                &Cell::text("Pune"),
                &ColumnSpec {
                    options: vec!["Chennai".into()],
                    ..col(ColumnType::SingleChoice)
                },
                &how,
            ),
            "isn't one of the options",
        ),
        (
            reason(&Cell::text("kovai@"), &col(ColumnType::Email), &how),
            "isn't an email address",
        ),
        (
            reason(&Cell::text("not a link"), &col(ColumnType::Url), &how),
            "isn't a web address",
        ),
        (
            reason(&Cell::text("12"), &col(ColumnType::Phone), &how),
            "isn't a phone number",
        ),
        (
            reason(
                &Cell::text("$50"),
                &ColumnSpec {
                    currency: Some(Currency::Rupee),
                    ..col(ColumnType::Currency)
                },
                &how,
            ),
            "is in $, not ₹",
        ),
        (
            reason(&Cell::text("bad\0value"), &col(ColumnType::Text), &how),
            "has a character that can't be stored",
        ),
    ];
    for (r, text) in &cases {
        assert_eq!(r.to_string(), *text);
    }
    let sheet = support::sheet(workbooks::one_sheet(vec![
        vec![C::Formula("=NA()", "#N/A")],
        vec![C::Formula("=B3*2", "")],
    ]));
    let sheet = support::sheet(workbooks::without_formula_values(
        &workbooks::one_sheet(vec![
            vec![C::Formula("=NA()", "#N/A")],
            vec![C::Formula("=B3*2", "")],
        ]),
        &["A2"],
    ))
    .rows
    .into_iter()
    .chain(sheet.rows.into_iter().take(0))
    .collect::<Vec<_>>();
    let whole = col(ColumnType::WholeNumber);
    assert_eq!(
        reason(sheet[0].cell(0).unwrap(), &whole, &how).to_string(),
        "is an Excel error"
    );
    assert_eq!(
        reason(sheet[1].cell(0).unwrap(), &whole, &how).to_string(),
        "has no saved value"
    );

    // The format: "<column>: “<value>” <reason>", or "<column>: <reason>"
    // when the cell is blank.
    let p = Problem {
        column: "Rating".into(),
        value: Some("n/a".into()),
        reason: Reason::NotWholeNumber,
    };
    assert_eq!(p.to_string(), "Rating: “n/a” isn't a whole number");
    let blank = Problem {
        column: "Supplier name".into(),
        value: None,
        reason: Reason::Blank,
    };
    assert_eq!(blank.to_string(), "Supplier name: is blank");
    let _ = (
        column_for(ColumnType::Text, &[]),
        DateOrder::DayMonth,
        t("x"),
    );
}

/// Scenario: A row with two bad cells
#[test]
fn a_row_with_two_bad_cells() {
    use featherbase::dtos::imports::ColumnChoice;
    use featherbase::models::spreadsheet_import::plan::{
        analyse, resolve_new_columns, NoExistingValues, UserSettings,
    };
    let rows = (2..=20)
        .map(|r| {
            let name = if r == 17 {
                C::Blank
            } else {
                t(&format!("S{r}"))
            };
            vec![name, if r == 17 { t("n/a") } else { C::Num(3.0) }]
        })
        .collect();
    let sheet = support::sheet(workbooks::table(&["Supplier name", "Rating"], rows));
    let me = UserSettings {
        time_zone: chrono_tz::UTC,
        date_order: DateOrder::DayMonth,
        country: "IN".into(),
    };
    let choices = vec![
        ColumnChoice {
            position: 0,
            required: Some(true),
            ..Default::default()
        },
        ColumnChoice {
            position: 1,
            col_type: Some("Whole number".into()),
            ..Default::default()
        },
    ];
    let columns = resolve_new_columns(&sheet, Some(1), &choices, None, &me);
    let analysis = analyse(
        &sheet,
        Some(1),
        &columns,
        &NoExistingValues,
        &Default::default(),
        chrono_tz::UTC,
    );
    let waiting: Vec<_> = analysis.rows.iter().filter(|r| !r.fits()).collect();
    assert_eq!(waiting.len(), 1, "counts once");
    let text: Vec<String> = waiting[0]
        .problems
        .iter()
        .map(ToString::to_string)
        .collect();
    assert_eq!(
        text.join("; "),
        "Rating: “n/a” isn't a whole number; Supplier name: is blank"
    );
}

/// Scenario: Each reason, for the key, unique and no-match reasons, as the
/// table's rules report them through an import into an existing table.
#[tokio::test]
#[serial_test::serial]
async fn each_reason_for_keys_and_unique_values() {
    use featherbase::app::App;
    use loco_rs::testing::prelude::*;
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = crate::support::siraj(&request).await;
        let existing = crate::spreadsheet_import::existing::products(&request, &auth).await;
        let file = crate::spreadsheet_import::existing::price_list(&[
            ("", Some(1.0)),
            ("P-900", Some(2.0)),
        ]);
        let choices = crate::spreadsheet_import::existing::into(existing, vec![]);
        let (_, review) = crate::spreadsheet_import::existing::review(&request, &auth, "prices.xlsx", file, &choices).await;
        assert_eq!(review.preview.groups, ["Code: is blank (1)", "Code: matches no row in Products (1)"]);
        let adding = crate::spreadsheet_import::existing::mode(existing, "add");
        let file = crate::spreadsheet_import::existing::price_list(&[("P-101", Some(1.0)), ("Q-1", Some(2.0)), ("q-1", Some(3.0))]);
        let (review, _) = crate::spreadsheet_import::existing::import(&request, &auth, "new.xlsx", file, &adding).await;
        assert_eq!(review.preview.groups, ["Code: already exists (1)", "Code: is also in an earlier row (1)"]);
        let vendors = crate::spreadsheet_import::existing::vendors(&request, &auth).await;
        let file = crate::support::workbooks::table(&["Name", "Email"], vec![vec![t("Again"), t("A@acme.in ")]]);
        crate::spreadsheet_import::existing::import(&request, &auth, "vendors.xlsx", file, &crate::spreadsheet_import::existing::mode(vendors, "add")).await;
        let mut reasons: Vec<String> = Vec::new();
        for table in [existing, vendors] {
            reasons.extend(
                crate::spreadsheet_import::existing::waiting(&request, &auth, table)
                    .await
                    .into_iter()
                    .map(|(_, _, r)| r),
            );
        }
        assert_eq!(
            reasons,
            [
                "Code: “P-101” already exists",
                "Code: “q-1” already exists",
                "Email: “A@acme.in ” already exists", // the value as written in the file
            ]
        );
    })
    .await;
}
