use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, ImportChoices},
    spreadsheet::{
        cell_values::{self, ColumnSpec, ColumnType, Reading, Value},
        Cell,
    },
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{india, stored_and_shown};
use crate::support::{
    self,
    workbooks::{self, t, C},
};

/// Scenario: Each Text case
#[test]
fn each_text_case() {
    let long = "x".repeat(300);
    let sheet = support::sheet(workbooks::one_sheet(vec![
        vec![t("00042")],
        vec![t("  Acme Traders ")],
        vec![C::NumF(42.0, "00000")],
        vec![t(&long)],
        vec![t("  Main road ")],
        vec![t("Main road\nChennai")],
    ]));
    let cell = |row: usize| sheet.rows[row].cell(0).expect("cell").clone();
    let text = ColumnSpec::of(ColumnType::Text);
    let long_text = ColumnSpec::of(ColumnType::LongText);
    let stored = |c: &Cell, col: &ColumnSpec| stored_and_shown(c, col).map(|(v, _)| v);
    let s = |v: &str| Some(Value::Text(v.to_string()));

    assert_eq!(stored(&cell(0), &text), s("00042"));
    assert_eq!(stored(&cell(1), &text), s("Acme Traders"));
    assert_eq!(stored(&cell(2), &text), s("00042"));
    assert_eq!(
        stored(&cell(3), &text),
        None,
        "300 characters don't fit Text"
    );
    // The limit is 255 characters: 255 fit, 256 don't.
    assert_eq!(stored(&Cell::text("y".repeat(255)), &text), s(&"y".repeat(255)));
    assert_eq!(stored(&Cell::text("y".repeat(256)), &text), None, "256 don't fit");
    assert_eq!(
        stored(&Cell::text("bad\0value"), &text),
        None,
        "a null character doesn't fit"
    );
    assert_eq!(stored(&cell(4), &long_text), s("  Main road "));
    assert_eq!(stored(&cell(5), &long_text), s("Main road\nChennai"));
    assert!(matches!(
        cell_values::read(Some(&cell(3)), &text, &india(), &cell_values::NoLinks),
        Reading::DoesNotFit(_)
    ));
}

fn spaced_names() -> Vec<u8> {
    let rows = (1..=20)
        .map(|i| {
            let name = if i <= 12 {
                format!("  Supplier {i} ")
            } else {
                format!("Supplier {i}")
            };
            vec![t(&name), t(&format!(" SUP-{i} "))]
        })
        .collect();
    workbooks::table(&["Supplier name", "Code"], rows)
}

/// Scenario: I'm told about trimmed spaces
#[tokio::test]
#[serial]
async fn im_told_about_trimmed_spaces() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", spaced_names())
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        let notes = &review.columns[0].notes;
        assert!(
            notes
                .iter()
                .any(|n| n.text == "12 values had spaces around them; trimmed"
                    && n.action_label.as_deref() == Some("Keep them")),
            "notes: {notes:?}"
        );
    })
    .await;
}

/// Scenario: I keep the spaces
#[tokio::test]
#[serial]
async fn i_keep_the_spaces() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", spaced_names())
            .await
            .unwrap();
        let choices = ImportChoices {
            module_id: Some(1),
            columns: vec![ColumnChoice {
                position: 0,
                keep_spaces: Some(true),
                ..Default::default()
            }],
            ..Default::default()
        };
        let line = support::start(&request, &auth, &up.id, &choices, &[])
            .await
            .unwrap();
        assert_eq!(line.status, "done", "{line:?}");
        let table: featherbase::dtos::tables::TableView = request
            .get(&format!(
                "/api/tables/{}?page_size=500",
                line.table_id.unwrap()
            ))
            .add_header(auth.0.clone(), auth.1.clone())
            .await
            .json();
        let names: Vec<&str> = table.records.iter().map(|r| r.cells[0].as_str()).collect();
        let codes: Vec<&str> = table.records.iter().map(|r| r.cells[1].as_str()).collect();
        assert_eq!(names.iter().filter(|n| n.starts_with("  ")).count(), 12);
        assert!(
            codes.iter().all(|c| !c.starts_with(' ')),
            "Code is still trimmed"
        );
    })
    .await;
}

/// VERIFY-2 K18 (policy P: every choice is shown and can be overridden):
/// after "Keep them", "Keep them apart" or "Keep as written" the column
/// still says what was chosen and offers the way back.
#[tokio::test]
#[serial]
async fn every_keep_choice_can_be_undone() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let cases: Vec<(&str, Vec<u8>, &str, &str, &str)> = vec![
            ("spaces.xlsx", spaced_names(), "Text", "Spaces around values kept", "Trim them"),
            (
                "cities.xlsx",
                workbooks::table(&["City"], ["Chennai", "chennai", "Mumbai", "Chennai", "Pune", "Mumbai"].iter().map(|c| vec![t(c)]).collect()),
                "Single choice",
                "Spellings kept apart",
                "Merge them",
            ),
            (
                "sites.xlsx",
                workbooks::table(&["Website"], vec![vec![t("acme.in")], vec![t("https://kovai.in")]]),
                "URL",
                "Links kept as written",
                "Add https://",
            ),
            (
                "phones.xlsx",
                workbooks::table(&["Phone"], vec![vec![t("044-2345 6789")], vec![t("+91 98000 40001")]]),
                "Phone",
                "Phone numbers kept as written",
                "Tidy them",
            ),
        ];
        for (name, bytes, col_type, text, label) in cases {
            let up = support::upload(&request, &auth, name, bytes).await.unwrap();
            let keep = ColumnChoice {
                position: 0,
                col_type: Some(col_type.into()),
                keep_spaces: (col_type == "Text").then_some(true),
                keep_as_written: (col_type != "Text").then_some(true),
                ..Default::default()
            };
            let review = support::review(&request, &auth, &up.id, &ImportChoices { columns: vec![keep], ..Default::default() }).await;
            let notes = &review.columns[0].notes;
            assert!(
                notes.iter().any(|n| n.text == text && n.action_label.as_deref() == Some(label)),
                "{name}: {notes:?}"
            );
        }
    })
    .await;
}
