use featherbase::{
    app::App,
    dtos::{
        imports::{ColumnChoice, ImportChoices, Review},
        tables::TableView,
    },
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{
    self,
    workbooks::{self, t, C},
};

/// Scenario: Samples and counts
#[tokio::test]
#[serial]
async fn samples_and_counts() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(40))
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        let summary: Vec<(&str, &str)> = review
            .columns
            .iter()
            .map(|c| (c.name.as_str(), c.col_type.as_str()))
            .collect();
        assert_eq!(
            summary,
            vec![
                ("Name", "Text"),
                ("Code", "Text"),
                ("Rating", "Whole number"),
                ("Active", "Yes/No"),
                ("Since", "Date"),
            ]
        );
        for column in &review.columns {
            assert_eq!(column.samples.len(), 3, "{}", column.name);
            assert_eq!(column.fit_text, "all 40 fit", "{}", column.name);
        }
        assert_eq!(
            review.columns[0].samples,
            ["Supplier 01", "Supplier 02", "Supplier 03"]
        );
        assert_eq!(review.columns[3].samples, ["Yes", "Yes", "No"]);
        assert_eq!(
            review.columns[4].samples,
            ["02/01/2020", "03/01/2020", "04/01/2020"]
        );
    })
    .await;
}

async fn review_of(
    request: &loco_rs::TestServer,
    bytes: Vec<u8>,
    columns: Vec<ColumnChoice>,
) -> Review {
    let auth = support::siraj(request).await;
    let up = support::upload(request, &auth, "suppliers.xlsx", bytes)
        .await
        .unwrap();
    let choices = ImportChoices {
        module_id: Some(1),
        columns,
        ..Default::default()
    };
    support::review(request, &auth, &up.id, &choices).await
}

fn col(position: u32) -> ColumnChoice {
    ColumnChoice {
        position,
        ..Default::default()
    }
}

/// Scenario: Samples as they will be stored
#[tokio::test]
#[serial]
async fn samples_as_they_will_be_stored() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let bytes = workbooks::table(&["Phone"], vec![vec![t("044-2345 6789")], vec![t("12")]]);
        let phone = ColumnChoice {
            col_type: Some("Phone".into()),
            ..col(0)
        };
        let review = review_of(&request, bytes, vec![phone]).await;
        assert_eq!(review.columns[0].samples, ["+91 44 2345 6789", "12"]);
    })
    .await;
}

fn ratings() -> Vec<u8> {
    let rows = (2..=41)
        .map(|row| {
            let rating = if row == 17 || row == 31 {
                t("n/a")
            } else {
                C::Num(f64::from(row % 5 + 1))
            };
            vec![t(&format!("Supplier {row}")), rating]
        })
        .collect();
    workbooks::table(&["Supplier name", "Rating"], rows)
}

/// Scenario: See which values don't fit
#[tokio::test]
#[serial]
async fn see_which_values_dont_fit() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let review = review_of(&request, ratings(), vec![]).await;
        let rating = &review.columns[1];
        assert_eq!(rating.fit_text, "2 of 40 don't fit");
        let listed: Vec<String> = rating
            .dont_fit
            .iter()
            .map(|d| format!("Row {}: {}", d.row, d.value))
            .collect();
        assert_eq!(listed, ["Row 17: n/a", "Row 31: n/a"]);
    })
    .await;
}

/// Scenario: I rename a column
#[tokio::test]
#[serial]
async fn i_rename_a_column() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let rename = ColumnChoice {
            name: Some("Name".into()),
            ..col(0)
        };
        let review = review_of(&request, ratings(), vec![rename]).await;
        assert_eq!(review.columns[0].name, "Name");
    })
    .await;
}

/// Scenario: Two columns with one name
#[tokio::test]
#[serial]
async fn two_columns_with_one_name() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let bytes = workbooks::table(
            &["Supplier name", "Code"],
            vec![vec![t("Acme"), t("SUP-1")]],
        );
        let rename = ColumnChoice {
            name: Some("Code".into()),
            ..col(0)
        };
        let review = review_of(&request, bytes, vec![rename]).await;
        assert_eq!(review.columns[0].name, "Code (2)");
        assert_eq!(
            review.columns[0].name_note.as_deref(),
            Some("Saved as “Code (2)”: another column is called Code.")
        );
        assert_eq!(review.columns[1].name, "Code");
        // VERIFY-2 K18: the note names the other column as it is.
        let lower = ColumnChoice {
            name: Some("code".into()),
            ..col(0)
        };
        let bytes = workbooks::table(&["Supplier name", "Code"], vec![vec![t("Acme"), t("SUP-1")]]);
        let review = review_of(&request, bytes, vec![lower]).await;
        assert_eq!(
            review.columns[0].name_note.as_deref(),
            Some("Saved as “code (2)”: another column is called Code.")
        );
    })
    .await;
}

/// Scenario: A column name that is too long
#[tokio::test]
#[serial]
async fn a_column_name_that_is_too_long() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let long = "N".repeat(101);
        let bytes = workbooks::table(&[&long, "Code"], vec![vec![t("Acme"), t("SUP-1")]]);
        let review = review_of(&request, bytes, vec![]).await;
        assert!(review.blocking.contains(&format!(
            "The column name “{long}” is longer than 100 characters. Rename it."
        )));
        assert!(!review.can_import);
    })
    .await;
}

/// Scenario: I change a type
#[tokio::test]
#[serial]
async fn i_change_a_type() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let text = ColumnChoice {
            col_type: Some("Text".into()),
            ..col(1)
        };
        let review = review_of(&request, ratings(), vec![text]).await;
        assert_eq!(review.columns[1].fit_text, "all 40 fit");
    })
    .await;
}

/// Scenario: I skip a column
#[tokio::test]
#[serial]
async fn i_skip_a_column() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let bytes = workbooks::table(
            &["Name", "Notes"],
            vec![vec![t("Acme"), t("call back")], vec![t("Bharat"), t("ok")]],
        );
        let up = support::upload(&request, &auth, "suppliers.xlsx", bytes)
            .await
            .unwrap();
        let choices = ImportChoices {
            module_id: Some(1),
            columns: vec![ColumnChoice {
                skip: Some(true),
                ..col(1)
            }],
            ..Default::default()
        };
        let line = support::start(&request, &auth, &up.id, &choices, &[])
            .await
            .unwrap();
        let table: TableView = request
            .get(&format!("/api/tables/{}", line.table_id.unwrap()))
            .add_header(auth.0.clone(), auth.1.clone())
            .await
            .json();
        let names: Vec<&str> = table.columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["Name"]);
        assert_eq!(table.records[0].cells, ["Acme"]);
    })
    .await;
}

/// Scenario: I make a column required
#[tokio::test]
#[serial]
async fn i_make_a_column_required() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let bytes = workbooks::table(
            &["Supplier name", "Code"],
            vec![
                vec![t("Acme"), t("1")],
                vec![C::Blank, t("2")],
                vec![C::Blank, t("3")],
                vec![t("Kovai"), t("4")],
            ],
        );
        let required = ColumnChoice {
            required: Some(true),
            ..col(0)
        };
        let review = review_of(&request, bytes, vec![required]).await;
        assert_eq!(
            review.columns[0].blank_required.as_deref(),
            Some("2 blank in a required column")
        );
    })
    .await;
}

/// Scenario: I make a column the key
#[tokio::test]
#[serial]
async fn i_make_a_column_the_key() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let rows = (2..=21)
            .map(|row| {
                let code = if row == 8 || row == 20 {
                    "SUP-007".to_string()
                } else {
                    format!("SUP-{}", 100 + row)
                };
                vec![t(&format!("Supplier {row}")), t(&code)]
            })
            .collect();
        let key = ColumnChoice {
            key: Some(true),
            ..col(1)
        };
        let review = review_of(
            &request,
            workbooks::table(&["Name", "Code"], rows),
            vec![key],
        )
        .await;
        assert_eq!(
            review.columns[1].repeated.as_deref(),
            Some("1 repeated key")
        );
    })
    .await;
}

/// Scenario: I make a column a link
#[tokio::test]
#[serial]
async fn i_make_a_column_a_link() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let suppliers = support::make_table(
            &ctx,
            1,
            "Suppliers",
            &["Code", "Name"],
            Some("Code"),
            Some("Name"),
            &[&["SUP-001", "Acme"], &["SUP-002", "Bharat"]],
        )
        .await;
        let bytes = workbooks::table(
            &["Order", "Supplier"],
            vec![
                vec![t("O-1"), t("sup-001")],
                vec![t("O-2"), t("Bharat")],
                vec![t("O-3"), t("Nobody")],
            ],
        );
        let before = review_of(&request, bytes.clone(), vec![]).await;
        assert_eq!(before.columns[1].fit_text, "all 3 fit");
        let link = ColumnChoice {
            col_type: Some("Link".into()),
            link_to: Some(suppliers),
            ..col(1)
        };
        let review = review_of(&request, bytes, vec![link]).await;
        let supplier = &review.columns[1];
        assert_eq!(supplier.col_type, "Link");
        assert_eq!(supplier.fit_text, "1 of 3 don't fit");
        assert_eq!(
            supplier.samples,
            ["Acme", "Bharat", "Nobody"],
            "a link shows as the linked record shows"
        );
        assert!(
            review
                .preview
                .groups
                .contains(&"Supplier: matches no row in Suppliers (1)".to_string()),
            "{:?}",
            review.preview.groups
        );
    })
    .await;
}

fn people() -> Vec<u8> {
    workbooks::table(
        &["Code", "Name", "City"],
        vec![
            vec![t("SUP-1"), t("Acme"), t("Chennai")],
            vec![t("SUP-2"), t("Bharat"), t("Pune")],
        ],
    )
}

/// Scenario: The display column is chosen
#[tokio::test]
#[serial]
async fn the_display_column_is_chosen() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let key = ColumnChoice {
            key: Some(true),
            ..col(0)
        };
        let review = review_of(&request, people(), vec![key]).await;
        let display: Vec<&str> = review
            .columns
            .iter()
            .filter(|c| c.display)
            .map(|c| c.name.as_str())
            .collect();
        assert_eq!(display, ["Name"]);
    })
    .await;
}

/// Scenario: I choose another display column
#[tokio::test]
#[serial]
async fn i_choose_another_display_column() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", people())
            .await
            .unwrap();
        let choices = ImportChoices {
            module_id: Some(1),
            display_column: Some(2),
            ..Default::default()
        };
        let line = support::start(&request, &auth, &up.id, &choices, &[])
            .await
            .unwrap();
        let table: TableView = request
            .get(&format!("/api/tables/{}", line.table_id.unwrap()))
            .add_header(auth.0.clone(), auth.1.clone())
            .await
            .json();
        let display: Vec<&str> = table
            .columns
            .iter()
            .filter(|c| c.display)
            .map(|c| c.name.as_str())
            .collect();
        assert_eq!(display, ["City"]);
        assert_eq!(table.records[0].shown_as, "Chennai");
    })
    .await;
}
