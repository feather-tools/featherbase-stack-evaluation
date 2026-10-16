use featherbase::{app::App, dtos::imports::ImportChoices};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::existing::{self, column, into, mode, price_list, records, waiting};
use crate::support::{
    self,
    workbooks::{self, t, C},
};

/// Scenario: Add every row
#[tokio::test]
#[serial]
async fn add_every_row() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let rows: Vec<(String, Option<f64>)> = (1..=10).map(|i| (format!("Q-{i}"), Some(50.0))).collect();
        let rows: Vec<(&str, Option<f64>)> = rows.iter().map(|(c, p)| (c.as_str(), *p)).collect();
        let (review, line) = existing::import(&request, &auth, "new.xlsx", price_list(&rows), &mode(table, "add")).await;
        assert_eq!(review.preview.counts_text, "10 will be added");
        assert_eq!(line.summary, "10 added");
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records.len(), 20);
        assert_eq!(records[0], ["P-101", "Part 1", "100", "5"], "existing ones untouched");
    })
    .await;
}

/// Scenario: Update matching rows is chosen for me
#[tokio::test]
#[serial]
async fn update_matching_rows_is_chosen_for_me() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let (_, review) = existing::review(&request, &auth, "prices.xlsx", price_list(&[("P-101", Some(120.0))]), &into(table, vec![])).await;
        let m = review.mode.as_ref().expect("a mode");
        assert_eq!((m.mode.as_str(), m.chosen_by_you), ("update", false));
        assert_eq!(m.match_column, Some(column(&review, "Code")));
        let labels: Vec<&str> = m.offered.iter().map(|o| o.label.as_str()).collect();
        assert_eq!(labels, ["Add every row", "Update matching rows", "Update matching rows and add the rest"]);
    })
    .await;
}

/// Scenario: I change the mode
#[tokio::test]
#[serial]
async fn i_change_the_mode() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = price_list(&[("Q-1", Some(10.0)), ("Q-2", Some(20.0))]);
        let (_, review) = existing::review(&request, &auth, "new.xlsx", file, &mode(table, "add")).await;
        assert_eq!(review.mode.as_ref().unwrap().mode, "add");
        assert!(review.mode.as_ref().unwrap().chosen_by_you);
        assert_eq!(review.preview.counts_text, "2 will be added");
    })
    .await;
}

/// Scenario: Update matching rows
#[tokio::test]
#[serial]
async fn update_matching_rows() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let rows: Vec<(String, Option<f64>)> = (1..=10).map(|i| (format!("P-1{i:02}"), Some(f64::from(i * 100 + 7)))).collect();
        let rows: Vec<(&str, Option<f64>)> = rows.iter().map(|(c, p)| (c.as_str(), *p)).collect();
        let (review, line) = existing::import(&request, &auth, "prices.xlsx", price_list(&rows), &into(table, vec![])).await;
        assert_eq!(review.preview.counts_text, "10 will be updated");
        assert_eq!(line.summary, "10 updated");
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records.len(), 10);
        assert_eq!(records[0], ["P-101", "Part 1", "107", "5"], "the file's price, the other values kept");
        assert_eq!(records[9], ["P-110", "Part 10", "1,007", "5"]);
    })
    .await;
}

/// Scenario: Letter case and spaces in a key
#[tokio::test]
#[serial]
async fn letter_case_and_spaces_in_a_key() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let (_, line) = existing::import(&request, &auth, "prices.xlsx", price_list(&[("p-104 ", Some(450.0))]), &into(table, vec![])).await;
        assert_eq!(line.summary, "1 updated");
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records[3], ["P-104", "Part 4", "450", "5"]);
    })
    .await;
}

/// Scenario: The stored spelling of the key stays
#[tokio::test]
#[serial]
async fn the_stored_spelling_of_the_key_stays() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = workbooks::table(&["Code", "Name", "Price"], vec![vec![t("p-104 "), t("Part 4"), C::Num(400.0)]]);
        let (review, line) = existing::import(&request, &auth, "same.xlsx", file, &into(table, vec![])).await;
        assert_eq!(review.preview.counts_text, "1 unchanged");
        assert_eq!(line.summary, "1 unchanged");
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records[3][0], "P-104");
    })
    .await;
}

/// Scenario: Update matching rows and add the rest
#[tokio::test]
#[serial]
async fn update_matching_rows_and_add_the_rest() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let mut rows: Vec<(String, Option<f64>)> = (1..=8).map(|i| (format!("P-1{i:02}"), Some(1.0))).collect();
        rows.extend([("P-900".to_string(), Some(9.0)), ("P-901".to_string(), Some(9.0))]);
        let rows: Vec<(&str, Option<f64>)> = rows.iter().map(|(c, p)| (c.as_str(), *p)).collect();
        let (review, line) = existing::import(&request, &auth, "prices.xlsx", price_list(&rows), &mode(table, "update_or_add")).await;
        assert_eq!(review.preview.counts_text, "2 will be added · 8 will be updated");
        assert_eq!(line.summary, "2 added · 8 updated");
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records.len(), 12);
        assert_eq!(records[10], ["P-900", "", "9", ""]);
    })
    .await;
}

/// Scenario: I match on another unique column
#[tokio::test]
#[serial]
async fn i_match_on_another_unique_column() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products_with_barcodes(&request, &auth).await;
        let file = || workbooks::table(&["Barcode", "Price"], vec![vec![t("8902"), C::Num(222.0)]]);
        let (_, first) = existing::review(&request, &auth, "barcodes.xlsx", file(), &into(table, vec![])).await;
        let barcode = column(&first, "Barcode");
        let names: Vec<&str> = first.mode.as_ref().unwrap().match_columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["Code", "Barcode"]);
        let choices = ImportChoices { mode: Some("update".into()), match_column: Some(barcode), ..into(table, vec![]) };
        let (_, line) = existing::import(&request, &auth, "barcodes.xlsx", file(), &choices).await;
        assert_eq!(line.summary, "1 updated");
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records[1], ["P-102", "8902", "222"]);
    })
    .await;
}

/// Scenario: A table with no key column
#[tokio::test]
#[serial]
async fn a_table_with_no_key_column() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::vendors(&request, &auth).await;
        let file = workbooks::table(&["Name", "Email"], vec![vec![t("Deccan"), t("d@deccan.in")]]);
        let (_, review) = existing::review(&request, &auth, "vendors.xlsx", file, &into(table, vec![])).await;
        let m = review.mode.as_ref().unwrap();
        assert_eq!((m.mode.as_str(), m.match_column), ("add", None));
    })
    .await;
}

/// Scenario: I choose a unique column to match on
#[tokio::test]
#[serial]
async fn i_choose_a_unique_column_to_match_on() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::vendors(&request, &auth).await;
        let file = || workbooks::table(&["Name", "Email"], vec![vec![t("Acme Traders"), t("A@ACME.IN")]]);
        let (_, review) = existing::review(&request, &auth, "vendors.xlsx", file(), &mode(table, "update")).await;
        let m = review.mode.as_ref().unwrap();
        let names: Vec<&str> = m.match_columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["Email"]);
        assert_eq!(m.match_column, Some(column(&review, "Email")), "the only one is chosen");
        let (_, line) = existing::import(&request, &auth, "vendors.xlsx", file(), &mode(table, "update")).await;
        assert_eq!(line.summary, "1 updated");
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records[0], ["Acme Traders", "a@acme.in"]);
    })
    .await;
}

/// Scenario: Nothing to match on
#[tokio::test]
#[serial]
async fn nothing_to_match_on() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::visits(&request, &auth).await;
        let file = workbooks::table(&["Place", "Day"], vec![vec![t("Madurai"), t("Friday")]]);
        let (_, review) = existing::review(&request, &auth, "visits.xlsx", file, &into(table, vec![])).await;
        let m = review.mode.as_ref().unwrap();
        let offered: Vec<&str> = m.offered.iter().map(|o| o.mode.as_str()).collect();
        assert_eq!(offered, ["add"]);
    })
    .await;
}

/// Scenario: A blank cell keeps the value; and a table column missing from
/// the file keeps its value in updated rows.
#[tokio::test]
#[serial]
async fn a_blank_cell_keeps_the_value() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = workbooks::table(&["Code", "Price", "Discount"], vec![vec![t("P-104"), C::Num(410.0), C::Blank]]);
        let (_, line) = existing::import(&request, &auth, "prices.xlsx", file, &into(table, vec![])).await;
        assert_eq!(line.summary, "1 updated");
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records[3], ["P-104", "Part 4", "410", "5"], "Discount and Name kept");
    })
    .await;
}

/// Scenario: A blank stays blank
#[tokio::test]
#[serial]
async fn a_blank_stays_blank() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::suppliers(&request, &auth).await;
        let file = workbooks::table(&["Supplier Name", "Code", "City"], vec![vec![t("Deccan"), t("SUP-004"), C::Blank]]);
        let (review, _) = existing::import(&request, &auth, "more.xlsx", file, &mode(table, "add")).await;
        assert_eq!(review.preview.counts_text, "1 will be added");
        assert!(review.preview.groups.is_empty(), "nothing is flagged");
        let (_, records) = records(&request, &auth, table).await;
        assert_eq!(records[3], ["Deccan", "SUP-004", ""]);
    })
    .await;
}

/// Scenario: Unchanged rows
#[tokio::test]
#[serial]
async fn unchanged_rows() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let rows: Vec<(String, Option<f64>)> = (1..=10)
            .map(|i| (format!("P-1{i:02}"), Some(f64::from(if i <= 3 { i * 100 } else { i * 100 + 1 }))))
            .collect();
        let rows: Vec<(&str, Option<f64>)> = rows.iter().map(|(c, p)| (c.as_str(), *p)).collect();
        let (review, line) = existing::import(&request, &auth, "prices.xlsx", price_list(&rows), &into(table, vec![])).await;
        assert_eq!(review.preview.counts_text, "7 will be updated · 3 unchanged");
        assert_eq!(line.summary, "7 updated · 3 unchanged");
    })
    .await;
}

/// Scenario: A key that matches nothing; A blank key; The same key twice
/// in the file (updating)
#[tokio::test]
#[serial]
async fn keys_that_cant_update() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = price_list(&[("P-900", Some(1.0)), ("", Some(2.0)), ("P-101", Some(3.0)), ("P-102", Some(4.0)), ("P-101", Some(5.0))]);
        let (review, line) = existing::import(&request, &auth, "prices.xlsx", file, &into(table, vec![])).await;
        assert_eq!(review.preview.counts_text, "2 will be updated · 3 will go to Rows to fix");
        assert_eq!(
            review.preview.groups,
            ["Code: is also in an earlier row (1)", "Code: is blank (1)", "Code: matches no row in Products (1)"]
        );
        assert_eq!(line.summary, "2 updated · 3 sent to Rows to fix");
        // V15: row 6 keeps "is also in row 4" after the import; it can only
        // be changed or discarded, never shown as fitting.
        assert_eq!(
            waiting(&request, &auth, table).await,
            [
                (2, "update".to_string(), "Code: “P-900” matches no row in Products".to_string()),
                (3, "update".to_string(), "Code: is blank".to_string()),
                (6, "update".to_string(), "Code: “P-101” is also in row 4".to_string()),
            ]
        );
        let view = crate::rows_to_fix::list(&request, &auth, table, "").await;
        let r6 = crate::rows_to_fix::row(&view, 6);
        assert!(!r6.fits_now);
        let (status, body) = crate::rows_to_fix::edit(&request, &auth, &r6, &[(crate::rows_to_fix::column_id(&view, "Code"), "P-105")]).await;
        assert_eq!((status, body["status"].as_str()), (200, Some("updated")), "changing the key lets it match again");
    })
    .await;
}

/// Scenario: A blank key when adding; An existing key when adding; The
/// same key twice in the file (adding)
#[tokio::test]
#[serial]
async fn keys_that_cant_be_added() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = price_list(&[("", Some(1.0)), ("P-101", Some(2.0)), ("Q-1", Some(3.0)), ("Q-1", Some(4.0))]);
        let (review, line) = existing::import(&request, &auth, "new.xlsx", file, &mode(table, "add")).await;
        assert_eq!(
            review.preview.groups,
            ["Code: already exists (1)", "Code: is also in an earlier row (1)", "Code: is blank (1)"]
        );
        assert_eq!(line.summary, "1 added · 3 sent to Rows to fix");
        // Row 5 was "is also in row 4"; row 4 has been added since.
        assert_eq!(
            waiting(&request, &auth, table).await,
            [
                (2, "add".to_string(), "Code: is blank".to_string()),
                (3, "add".to_string(), "Code: “P-101” already exists".to_string()),
                (5, "add".to_string(), "Code: “Q-1” already exists".to_string()),
            ]
        );
    })
    .await;
}

/// Scenario: A repeated unique value
#[tokio::test]
#[serial]
async fn a_repeated_unique_value() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::vendors(&request, &auth).await;
        let file = workbooks::table(&["Name", "Email"], vec![vec![t("Acme again"), t("a@acme.in")]]);
        existing::import(&request, &auth, "vendors.xlsx", file, &mode(table, "add")).await;
        assert_eq!(
            waiting(&request, &auth, table).await,
            [(2, "add".to_string(), "Email: “a@acme.in” already exists".to_string())]
        );
    })
    .await;
}
