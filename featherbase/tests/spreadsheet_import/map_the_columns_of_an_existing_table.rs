use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, ImportChoices},
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::existing::{self, column, into, records};
use crate::support::{
    self,
    workbooks::{self, t},
};

/// Scenario: Columns map by name
#[tokio::test]
#[serial]
async fn columns_map_by_name() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::suppliers(&request, &auth).await;
        let file = workbooks::table(&["supplier name", "Code"], vec![vec![t("Deccan"), t("SUP-004")], vec![t("Erode"), t("SUP-005")]]);
        let (_, review) = existing::review(&request, &auth, "more.xlsx", file, &into(table, vec![])).await;
        assert_eq!(review.destination.kind, "existing");
        assert_eq!(review.columns[0].maps_to, Some(column(&review, "Supplier Name")));
        assert_eq!(review.columns[0].samples, ["Deccan", "Erode"]);
        assert_eq!(review.columns[0].fit_text, "all 2 fit");
        assert_eq!(review.columns[1].maps_to, Some(column(&review, "Code")));
    })
    .await;
}

/// Scenario: A name written without spaces
#[tokio::test]
#[serial]
async fn a_name_written_without_spaces() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::suppliers(&request, &auth).await;
        let file = workbooks::table(&["SupplierName", "Code"], vec![vec![t("Deccan"), t("SUP-004")]]);
        let (_, review) = existing::review(&request, &auth, "more.xlsx", file, &into(table, vec![])).await;
        assert_eq!(review.columns[0].maps_to, Some(column(&review, "Supplier Name")));
    })
    .await;
}

/// Scenario: I change a mapping
#[tokio::test]
#[serial]
async fn i_change_a_mapping() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::suppliers(&request, &auth).await;
        let file = || workbooks::table(&["Vendor", "Code"], vec![vec![t("Deccan"), t("SUP-004")]]);
        let (_, first) = existing::review(&request, &auth, "vendors.xlsx", file(), &into(table, vec![])).await;
        assert!(first.columns[0].skipped, "Vendor matches no column");
        // New suppliers: "Add every row" (the key would choose updating).
        let choices = ImportChoices {
            mode: Some("add".into()),
            ..into(table, vec![ColumnChoice { position: 0, map_to: Some(column(&first, "Supplier Name")), ..Default::default() }])
        };
        existing::import(&request, &auth, "vendors.xlsx", file(), &choices).await;
        let (_, rows) = records(&request, &auth, table).await;
        assert_eq!(rows[3], ["Deccan", "SUP-004", ""]);
    })
    .await;
}

/// Scenario: A file column with no match
#[tokio::test]
#[serial]
async fn a_file_column_with_no_match() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::suppliers(&request, &auth).await;
        let file = workbooks::table(&["Supplier Name", "Code", "Notes"], vec![vec![t("Deccan"), t("SUP-004"), t("new")]]);
        let (_, review) = existing::review(&request, &auth, "more.xlsx", file, &into(table, vec![])).await;
        let notes = &review.columns[2];
        assert!(notes.skipped);
        assert_eq!(notes.maps_to, None);
        assert!(!notes.added);
    })
    .await;
}

/// Scenario: I add a column
#[tokio::test]
#[serial]
async fn i_add_a_column() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::suppliers(&request, &auth).await;
        let file = || workbooks::table(&["Supplier Name", "Code", "Notes"], vec![vec![t("Deccan"), t("SUP-004"), t("new")], vec![t("Erode"), t("SUP-005"), t("old")]]);
        let add = ImportChoices {
            mode: Some("add".into()),
            ..into(table, vec![ColumnChoice { position: 2, add_column: Some(true), ..Default::default() }])
        };
        let (_, review) = existing::review(&request, &auth, "more.xlsx", file(), &add).await;
        let notes = &review.columns[2];
        assert!(notes.added && !notes.skipped);
        assert_eq!((notes.col_type.as_str(), notes.type_reason.as_str()), ("Text", "Text"));
        existing::import(&request, &auth, "more.xlsx", file(), &add).await;
        let (names, rows) = records(&request, &auth, table).await;
        assert_eq!(names, ["Supplier Name", "Code", "City", "Notes"]);
        assert_eq!(rows[0], ["Acme", "SUP-001", "Chennai", ""]);
        assert_eq!(rows[3], ["Deccan", "SUP-004", "", "new"]);
    })
    .await;
}

/// Scenario: A table column missing from the file (added rows)
#[tokio::test]
#[serial]
async fn a_table_column_missing_from_the_file() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::suppliers(&request, &auth).await;
        let file = workbooks::table(&["Supplier Name", "Code"], vec![vec![t("Deccan"), t("SUP-004")]]);
        let (review, line) = existing::import(&request, &auth, "more.xlsx", file, &existing::mode(table, "add")).await;
        assert_eq!(review.preview.counts_text, "1 will be added");
        assert_eq!(line.summary, "1 added");
        let (_, rows) = records(&request, &auth, table).await;
        assert_eq!(rows.len(), 4);
        assert_eq!(rows[3], ["Deccan", "SUP-004", ""], "no City");
    })
    .await;
}
