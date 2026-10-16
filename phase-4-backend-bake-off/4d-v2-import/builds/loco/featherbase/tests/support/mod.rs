//! Test support: workbooks generated in code, sign-in, and calls to the API.

pub mod workbooks;

use std::sync::Arc;

use axum::http::{HeaderName, HeaderValue};
use featherbase::{
    dtos::imports::{ImportChoices, ImportLineView, Review, UploadView},
    spreadsheet::{Sheet, Workbook},
};
use loco_rs::TestServer;
use serde_json::json;

pub const PASSWORD: &str = "12341234";

/// Signs in a seeded person and returns the auth header.
pub async fn sign_in(request: &TestServer, email: &str) -> (HeaderName, HeaderValue) {
    let response = request
        .post("/api/auth/login")
        .json(&json!({ "email": email, "password": PASSWORD }))
        .await;
    assert_eq!(
        response.status_code(),
        200,
        "sign-in failed: {}",
        response.text()
    );
    let token = response.json::<serde_json::Value>()["token"]
        .as_str()
        .expect("token")
        .to_string();
    (
        HeaderName::from_static("authorization"),
        HeaderValue::from_str(&format!("Bearer {token}")).expect("header"),
    )
}

pub async fn siraj(request: &TestServer) -> (HeaderName, HeaderValue) {
    sign_in(request, "siraj@example.com").await
}

/// Uploads a file; returns the upload, or the error response text.
pub async fn upload(
    request: &TestServer,
    auth: &(HeaderName, HeaderValue),
    file_name: &str,
    bytes: Vec<u8>,
) -> Result<UploadView, (u16, String)> {
    let form = axum_test::multipart::MultipartForm::new().add_part(
        "file",
        axum_test::multipart::Part::bytes(bytes).file_name(file_name.to_string()),
    );
    let response = request
        .post("/api/uploads")
        .add_header(auth.0.clone(), auth.1.clone())
        .multipart(form)
        .await;
    if response.status_code() == 200 {
        Ok(response.json())
    } else {
        Err((
            response.status_code().as_u16(),
            error_text(&response.text()),
        ))
    }
}

/// The message a person sees for an error response.
pub fn error_text(body: &str) -> String {
    serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| v["description"].as_str().map(ToString::to_string))
        .unwrap_or_else(|| body.to_string())
}

pub const INDIA: &str = "Asia/Kolkata";

/// Reviews an upload with my choices.
pub async fn review(
    request: &TestServer,
    auth: &(HeaderName, HeaderValue),
    upload: &str,
    choices: &ImportChoices,
) -> Review {
    let response = request
        .post(&format!("/api/imports/review/{upload}"))
        .add_header(auth.0.clone(), auth.1.clone())
        .json(&json!({ "choices": choices, "browser": { "time_zone": INDIA } }))
        .await;
    assert_eq!(
        response.status_code(),
        200,
        "review failed: {}",
        response.text()
    );
    response.json()
}

/// Presses Import with the preview on screen.
pub async fn start(
    request: &TestServer,
    auth: &(HeaderName, HeaderValue),
    upload: &str,
    choices: &ImportChoices,
    previewed_to_fix_rows: &[u32],
) -> Result<ImportLineView, (u16, String)> {
    let response = request
        .post("/api/imports")
        .add_header(auth.0.clone(), auth.1.clone())
        .json(&json!({
            "upload": upload,
            "choices": choices,
            "browser": { "time_zone": INDIA },
            "previewed_to_fix_rows": previewed_to_fix_rows,
        }))
        .await;
    if response.status_code() == 200 {
        Ok(response.json())
    } else {
        Err((
            response.status_code().as_u16(),
            error_text(&response.text()),
        ))
    }
}

/// Reads the first sheet of a generated workbook, as the import reads it.
pub fn sheet(bytes: Vec<u8>) -> Sheet {
    let wb = Workbook::open("test.xlsx", Arc::new(bytes)).expect("a workbook");
    let name = wb.chosen_sheet().expect("readable").expect("a sheet");
    wb.read_sheet(&name).expect("readable sheet")
}

/// Creates a table directly (owner Siraj) with text columns, the first being
/// the key unless `key` is None, and adds rows. Returns the table id.
pub async fn make_table(
    ctx: &loco_rs::app::AppContext,
    module_id: i64,
    name: &str,
    columns: &[&str],
    key: Option<&str>,
    display: Option<&str>,
    rows: &[&[&str]],
) -> i64 {
    use featherbase::{
        models::{
            records::{self, RowWrite, SaveNote},
            table_design::{self, NewColumn},
        },
        spreadsheet::cell_values::{ColumnSpec, ColumnType, Value},
    };
    use sea_orm::TransactionTrait;
    let txn = ctx.db.begin().await.unwrap();
    let new: Vec<NewColumn> = columns
        .iter()
        .map(|c| NewColumn {
            name: (*c).to_string(),
            spec: ColumnSpec::of(ColumnType::Text),
            required: key == Some(*c),
            unique: key == Some(*c),
            key: key == Some(*c),
            display: display == Some(*c),
        })
        .collect();
    let module = if module_id == 1 {
        "Purchasing"
    } else {
        "Sales"
    };
    let table = table_design::create_table(&txn, 1, module_id, module, name, &new)
        .await
        .unwrap();
    let writes: Vec<RowWrite> = rows
        .iter()
        .map(|r| {
            RowWrite::Add(
                r.iter()
                    .map(|v| (!v.is_empty()).then(|| Value::Text((*v).to_string())))
                    .collect(),
            )
        })
        .collect();
    records::save(
        &txn,
        &table,
        &writes,
        &SaveNote {
            actor: 1,
            note: None,
        },
    )
    .await
    .unwrap();
    txn.commit().await.unwrap();
    table.table.id
}

/// Gives a person rights on a table.
pub async fn grant(
    ctx: &loco_rs::app::AppContext,
    table_id: i64,
    user_id: i64,
    add: bool,
    edit: bool,
    change_columns: bool,
) {
    use featherbase::models::_entities::table_rights;
    use sea_orm::{ActiveModelTrait, ActiveValue::Set};
    table_rights::ActiveModel {
        table_id: Set(table_id),
        user_id: Set(user_id),
        can_view: Set(true),
        can_add: Set(add),
        can_edit: Set(edit),
        can_change_columns: Set(change_columns),
        is_owner: Set(false),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await
    .unwrap();
}

/// Presses Import having typed a number to confirm a large update.
pub async fn start_typed(
    request: &TestServer,
    auth: &(HeaderName, HeaderValue),
    upload: &str,
    choices: &ImportChoices,
    typed_count: Option<u32>,
) -> Result<ImportLineView, (u16, String)> {
    let response = request
        .post("/api/imports")
        .add_header(auth.0.clone(), auth.1.clone())
        .json(&json!({
            "upload": upload,
            "choices": choices,
            "browser": { "time_zone": INDIA },
            "previewed_to_fix_rows": [],
            "typed_count": typed_count,
        }))
        .await;
    if response.status_code() == 200 {
        Ok(response.json())
    } else {
        Err((response.status_code().as_u16(), error_text(&response.text())))
    }
}

/// An import's line as I see it.
pub async fn line(request: &TestServer, auth: &(HeaderName, HeaderValue), id: i64) -> ImportLineView {
    request.get(&format!("/api/imports/{id}")).add_header(auth.0.clone(), auth.1.clone()).await.json()
}
