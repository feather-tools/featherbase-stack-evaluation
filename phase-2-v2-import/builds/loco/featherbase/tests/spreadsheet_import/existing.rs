//! Helpers for importing into an existing table: the table is made by an
//! import, as a person would make it.

use featherbase::dtos::{
    imports::{ColumnChoice, DestinationChoice, ImportChoices, ImportLineView, Review},
    tables::TableView,
};
use loco_rs::TestServer;

use crate::support::{
    self,
    workbooks::{self, t, C},
};

pub type Auth = (axum::http::HeaderName, axum::http::HeaderValue);

/// Imports a file into a new table in Purchasing and returns its id.
pub async fn new_table(request: &TestServer, auth: &Auth, file: &str, bytes: Vec<u8>, columns: Vec<ColumnChoice>) -> i64 {
    let up = support::upload(request, auth, file, bytes).await.unwrap();
    let choices = ImportChoices {
        module_id: Some(1),
        destination: Some(DestinationChoice::New),
        columns,
        ..Default::default()
    };
    let review = support::review(request, auth, &up.id, &choices).await;
    let line = support::start(request, auth, &up.id, &choices, &review.preview.to_fix_rows).await.unwrap();
    assert_eq!(line.status, "done", "{line:?}");
    line.table_id.unwrap()
}

/// "Suppliers": Supplier Name, Code (the key) and City, with 3 rows.
pub async fn suppliers(request: &TestServer, auth: &Auth) -> i64 {
    let rows = vec![
        vec![t("Acme"), t("SUP-001"), t("Chennai")],
        vec![t("Bharat"), t("SUP-002"), t("Pune")],
        vec![t("Kovai"), t("SUP-003"), t("Madurai")],
    ];
    let key = ColumnChoice { position: 1, key: Some(true), ..Default::default() };
    let city = ColumnChoice { position: 2, col_type: Some("Text".into()), ..Default::default() };
    new_table(request, auth, "suppliers.xlsx", workbooks::table(&["Supplier Name", "Code", "City"], rows), vec![key, city]).await
}

/// "Products": Code (the key), Name, Price and Discount, P-101 to P-110,
/// priced 100 to 1000 with a 5 discount.
pub async fn products(request: &TestServer, auth: &Auth) -> i64 {
    let rows = (1..=10)
        .map(|i| vec![t(&format!("P-1{i:02}")), t(&format!("Part {i}")), C::Num(f64::from(i * 100)), C::Num(5.0)])
        .collect();
    let columns = vec![
        ColumnChoice { position: 0, key: Some(true), ..Default::default() },
        ColumnChoice { position: 2, col_type: Some("Number".into()), ..Default::default() },
        ColumnChoice { position: 3, col_type: Some("Number".into()), ..Default::default() },
    ];
    new_table(request, auth, "products.xlsx", workbooks::table(&["Code", "Name", "Price", "Discount"], rows), columns).await
}

/// My choices for an import into a table.
pub fn into(table: i64, columns: Vec<ColumnChoice>) -> ImportChoices {
    ImportChoices {
        module_id: Some(1),
        destination: Some(DestinationChoice::Existing { table_id: table }),
        columns,
        ..Default::default()
    }
}

/// Uploads and reviews.
pub async fn review(request: &TestServer, auth: &Auth, file: &str, bytes: Vec<u8>, choices: &ImportChoices) -> (String, Review) {
    let up = support::upload(request, auth, file, bytes).await.unwrap();
    let review = support::review(request, auth, &up.id, choices).await;
    (up.id, review)
}

/// Reviews and imports with the preview on screen.
pub async fn import(request: &TestServer, auth: &Auth, file: &str, bytes: Vec<u8>, choices: &ImportChoices) -> (Review, ImportLineView) {
    let (upload, review) = review(request, auth, file, bytes, choices).await;
    assert!(review.can_import, "{:?}", review.blocking);
    let line = support::start(request, auth, &upload, choices, &review.preview.to_fix_rows).await.unwrap();
    assert_eq!(line.status, "done", "{line:?}");
    (review, line)
}

/// The table's records, as shown, by its column names.
pub async fn records(request: &TestServer, auth: &Auth, table: i64) -> (Vec<String>, Vec<Vec<String>>) {
    let view: TableView = request
        .get(&format!("/api/tables/{table}?page_size=500"))
        .add_header(auth.0.clone(), auth.1.clone())
        .await
        .json();
    (view.columns.iter().map(|c| c.name.clone()).collect(), view.records.into_iter().map(|r| r.cells).collect())
}

/// The id of a table column by name.
pub fn column(review: &Review, name: &str) -> i64 {
    review.table_columns.iter().find(|c| c.name == name).unwrap_or_else(|| panic!("no column {name}")).id
}

/// "Products" with a unique Barcode as well as the key Code.
pub async fn products_with_barcodes(request: &TestServer, auth: &Auth) -> i64 {
    let rows = (1..=3)
        .map(|i| vec![t(&format!("P-10{i}")), t(&format!("890{i}")), C::Num(f64::from(i * 100))])
        .collect();
    let columns = vec![
        ColumnChoice { position: 0, key: Some(true), ..Default::default() },
        ColumnChoice { position: 1, col_type: Some("Text".into()), unique: Some(true), ..Default::default() },
        ColumnChoice { position: 2, col_type: Some("Number".into()), ..Default::default() },
    ];
    new_table(request, auth, "products.xlsx", workbooks::table(&["Code", "Barcode", "Price"], rows), columns).await
}

/// "Vendors": Name and a unique Email, no key.
pub async fn vendors(request: &TestServer, auth: &Auth) -> i64 {
    let rows = vec![vec![t("Acme"), t("a@acme.in")], vec![t("Kovai"), t("k@kovai.in")]];
    let email = ColumnChoice { position: 1, unique: Some(true), ..Default::default() };
    new_table(request, auth, "vendors.xlsx", workbooks::table(&["Name", "Email"], rows), vec![email]).await
}

/// "Visits": Place and Day, nothing unique.
pub async fn visits(request: &TestServer, auth: &Auth) -> i64 {
    let rows = vec![vec![t("Chennai"), t("Monday")], vec![t("Pune"), t("Tuesday")]];
    new_table(request, auth, "visits.xlsx", workbooks::table(&["Place", "Day"], rows), vec![]).await
}

/// The reasons of the open rows waiting in a table, by row number.
pub async fn waiting(request: &TestServer, auth: &Auth, table: i64) -> Vec<(u32, String, String)> {
    let view: featherbase::dtos::rows_to_fix::RowsToFixView = request
        .get(&format!("/api/tables/{table}/rows-to-fix"))
        .add_header(auth.0.clone(), auth.1.clone())
        .await
        .json();
    let mut rows: Vec<_> = view.rows.into_iter().map(|r| (r.row_number, r.action, r.reason)).collect();
    rows.sort();
    rows
}

/// A price list for Products: Code and Price, one row per (code, price).
pub fn price_list(rows: &[(&str, Option<f64>)]) -> Vec<u8> {
    workbooks::table(
        &["Code", "Price"],
        rows.iter().map(|(code, price)| vec![t(code), price.map_or(C::Blank, C::Num)]).collect(),
    )
}

pub fn mode(table: i64, mode: &str) -> ImportChoices {
    ImportChoices { mode: Some(mode.into()), ..into(table, vec![]) }
}

/// Reviews an upload already made.
pub async fn review_upload(request: &TestServer, auth: &Auth, upload: &str, choices: &ImportChoices) -> (String, Review) {
    (upload.to_string(), support::review(request, auth, upload, choices).await)
}
