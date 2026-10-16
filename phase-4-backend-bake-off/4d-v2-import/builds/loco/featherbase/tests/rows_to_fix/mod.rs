//! tables/rows-to-fix: one module per requirement, one test per scenario.

mod assign_and_discuss;
mod discard_a_row;
mod each_imports_share;
mod export_the_list;
mod fix_a_group_at_once;
mod fix_a_row;
mod fix_an_update_row;
mod held_values;
mod rows_wait_until_they_are_fixed;
mod races;
mod rough_edges;
mod who_can_fix;

use axum::http::{HeaderName, HeaderValue};
use featherbase::dtos::{
    imports::{ColumnChoice, ImportChoices, ImportLineView},
    rows_to_fix::{RowToFixView, RowsToFixView},
};
use loco_rs::TestServer;
use serde_json::json;

use crate::support::{self, workbooks::C};

pub type Auth = (HeaderName, HeaderValue);

/// Imports a sheet into a new table in Purchasing, with column choices.
pub async fn import(
    request: &TestServer,
    auth: &Auth,
    file: &str,
    bytes: Vec<u8>,
    columns: Vec<ColumnChoice>,
) -> ImportLineView {
    let up = support::upload(request, auth, file, bytes).await.unwrap();
    let choices = ImportChoices {
        module_id: Some(1),
        columns,
        ..Default::default()
    };
    let review = support::review(request, auth, &up.id, &choices).await;
    let line = support::start(request, auth, &up.id, &choices, &review.preview.to_fix_rows)
        .await
        .unwrap();
    assert_eq!(line.status, "done", "{line:?}");
    line
}

pub async fn list(request: &TestServer, auth: &Auth, table: i64, query: &str) -> RowsToFixView {
    let response = request
        .get(&format!("/api/tables/{table}/rows-to-fix{query}"))
        .add_header(auth.0.clone(), auth.1.clone())
        .await;
    assert_eq!(response.status_code(), 200, "{}", response.text());
    response.json()
}

pub fn row(view: &RowsToFixView, number: u32) -> RowToFixView {
    view.rows
        .iter()
        .find(|r| r.row_number == number)
        .cloned()
        .unwrap_or_else(|| panic!("row {number} waits"))
}

pub fn column_id(view: &RowsToFixView, name: &str) -> i64 {
    view.columns
        .iter()
        .find(|c| c.name == name)
        .map(|c| c.id)
        .unwrap()
}

/// Edits cells of a waiting row; returns the status code and the body.
pub async fn edit(
    request: &TestServer,
    auth: &Auth,
    row: &RowToFixView,
    cells: &[(i64, &str)],
) -> (u16, serde_json::Value) {
    let response = request
        .patch(&format!("/api/rows-to-fix/{}", row.id))
        .add_header(auth.0.clone(), auth.1.clone())
        .json(&json!({
            "version": row.version,
            "cells": cells.iter().map(|(c, t)| json!({"column_id": c, "text": t})).collect::<Vec<_>>(),
        }))
        .await;
    (response.status_code().as_u16(), response.json())
}

pub async fn group_fix(
    request: &TestServer,
    auth: &Auth,
    table: i64,
    kind: &str,
    column: i64,
    value: Option<&str>,
    rows: Option<Vec<i64>>,
) -> u16 {
    let response = request
        .post(&format!("/api/tables/{table}/rows-to-fix/fixes"))
        .add_header(auth.0.clone(), auth.1.clone())
        .json(&json!({"kind": kind, "column_id": column, "value": value, "rows": rows}))
        .await;
    assert!(response.status_code().is_success(), "{}", response.text());
    response.status_code().as_u16()
}

/// 40 suppliers (sheet rows 2–41): "n/a" ratings on rows 17 and 31, and no
/// Supplier name on row 25; Supplier name is made required.
pub fn suppliers_with_problems() -> (Vec<u8>, Vec<ColumnChoice>) {
    let rows = (2..=41)
        .map(|row| {
            let name = if row == 25 {
                C::Blank
            } else {
                support::workbooks::t(&format!("Supplier {row}"))
            };
            let rating = if row == 17 || row == 31 {
                support::workbooks::t("n/a")
            } else {
                C::Num(f64::from(row % 5 + 1))
            };
            vec![
                name,
                support::workbooks::t(&format!("SUP-{row:03}")),
                rating,
                support::workbooks::t(["Chennai", "Mumbai"][row as usize % 2]),
            ]
        })
        .collect();
    let bytes = support::workbooks::table(&["Supplier name", "Code", "Rating", "City"], rows);
    let required = ColumnChoice {
        position: 0,
        required: Some(true),
        ..Default::default()
    };
    let rating = ColumnChoice {
        position: 2,
        col_type: Some("Whole number".into()),
        ..Default::default()
    };
    let city = ColumnChoice {
        position: 3,
        col_type: Some("Single choice".into()),
        ..Default::default()
    };
    (bytes, vec![required, rating, city])
}
