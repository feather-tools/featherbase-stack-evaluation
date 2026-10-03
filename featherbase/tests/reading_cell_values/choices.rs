use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, ImportChoices},
    spreadsheet::{
        cell_values::{ColumnSpec, ColumnType, Value},
        Cell,
    },
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::stored_and_shown;
use crate::support::{
    self,
    workbooks::{self, t},
};

fn with_options(kind: ColumnType, options: &[&str]) -> ColumnSpec {
    ColumnSpec {
        options: options.iter().map(ToString::to_string).collect(),
        ..ColumnSpec::of(kind)
    }
}

/// Scenario: Each choice case
#[test]
fn each_choice_case() {
    let city = with_options(ColumnType::SingleChoice, &["Chennai", "Mumbai"]);
    let colours = with_options(ColumnType::MultipleChoice, &["Red", "Blue", "Green"]);
    let read = |s: &str, c: &ColumnSpec| stored_and_shown(&Cell::text(s), c).map(|(v, _)| v);
    assert_eq!(read("Chennai", &city), Some(Value::Text("Chennai".into())));
    assert_eq!(read("chennai", &city), Some(Value::Text("Chennai".into())));
    assert_eq!(
        read("Red, Blue", &colours),
        Some(Value::Choices(vec!["Red".into(), "Blue".into()]))
    );
    assert_eq!(read("Pune", &city), None, "not an option");
}

fn cities() -> Vec<u8> {
    let mut rows: Vec<_> = (0..9).map(|_| vec![t("Chennai")]).collect();
    rows.extend((0..2).map(|_| vec![t("chennai")]));
    rows.extend((0..5).map(|_| vec![t("Mumbai")]));
    rows.extend((0..5).map(|_| vec![t("Pune")]));
    workbooks::table(&["City"], rows)
}

/// Scenario: I'm told about merged spellings
#[tokio::test]
#[serial]
async fn im_told_about_merged_spellings() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "cities.xlsx", cities())
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        let city = &review.columns[0];
        assert_eq!(city.col_type, "Single choice");
        assert!(
            city.notes
                .iter()
                .any(|n| n.text == "chennai and Chennai merged as Chennai"
                    && n.action_label.as_deref() == Some("Keep them apart")),
            "{:?}",
            city.notes
        );
        assert_eq!(
            city.options
                .iter()
                .filter(|o| o.eq_ignore_ascii_case("chennai"))
                .count(),
            1
        );
        assert!(city.options.contains(&"Chennai".to_string()));
    })
    .await;
}

/// Scenario: I keep spellings apart
#[tokio::test]
#[serial]
async fn i_keep_spellings_apart() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "cities.xlsx", cities())
            .await
            .unwrap();
        let choices = ImportChoices {
            columns: vec![ColumnChoice {
                position: 0,
                keep_as_written: Some(true),
                ..Default::default()
            }],
            ..Default::default()
        };
        let review = support::review(&request, &auth, &up.id, &choices).await;
        let city = &review.columns[0];
        assert!(city.options.contains(&"Chennai".to_string()));
        assert!(city.options.contains(&"chennai".to_string()));
        // And each value keeps its own spelling.
        let start = ImportChoices {
            module_id: Some(1),
            ..choices
        };
        let line = support::start(&request, &auth, &up.id, &start, &[])
            .await
            .unwrap();
        let table: featherbase::dtos::tables::TableView = request
            .get(&format!(
                "/api/tables/{}?page_size=100",
                line.table_id.unwrap()
            ))
            .add_header(auth.0.clone(), auth.1.clone())
            .await
            .json();
        let lower = table
            .records
            .iter()
            .filter(|r| r.cells[0] == "chennai")
            .count();
        assert_eq!(lower, 2);
    })
    .await;
}
