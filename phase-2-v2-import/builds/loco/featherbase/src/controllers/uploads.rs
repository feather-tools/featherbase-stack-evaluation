//! Uploading a file: stored as uploaded (Loco storage), opened, and its
//! sheets listed with the one chosen for me.

use axum::extract::Multipart;
use loco_rs::prelude::*;

use crate::{
    dtos::imports::{SheetView, UploadView},
    models::{spreadsheet_import::sheets, uploads, users},
    spreadsheet::{workbook::MAX_BYTES, FileProblem},
};

#[debug_handler]
async fn create(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    mut multipart: Multipart,
) -> Result<Response> {
    let mut file = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|_| Error::BadRequest(FileProblem::TooLarge.to_string()))?
    {
        if field.name() == Some("file") {
            let name = field.file_name().unwrap_or("upload").to_string();
            let bytes = field
                .bytes()
                .await
                .map_err(|_| Error::BadRequest(FileProblem::TooLarge.to_string()))?;
            file = Some((name, bytes));
        }
    }
    let Some((file_name, bytes)) = file else {
        return bad_request("Choose a file to upload.");
    };
    if bytes.len() > MAX_BYTES {
        return bad_request(FileProblem::TooLarge.to_string());
    }
    let upload = uploads::Model::create(&ctx, auth.user.id, &file_name, bytes).await?;
    format::json(upload_view(&ctx, &upload).await?)
}

/// What the upload screen shows for a stored upload.
///
/// # Errors
/// When the file can't be read.
pub async fn upload_view(ctx: &AppContext, upload: &uploads::Model) -> Result<UploadView> {
    let file_name = upload.file_name.clone();
    let content = upload.bytes(ctx).await?;
    let summary = sheets::summarise(ctx, &upload.storage_key, &file_name, content).await?;
    Ok(UploadView {
        id: upload.pid.to_string(),
        file_name,
        sheets: summary
            .sheets
            .iter()
            .map(|s| SheetView {
                name: s.name.clone(),
                hidden: s.hidden,
            })
            .collect(),
        chosen_sheet: summary.chosen.clone(),
    })
}

pub fn routes() -> Routes {
    Routes::new().prefix("api/uploads").add("/", post(create))
}
