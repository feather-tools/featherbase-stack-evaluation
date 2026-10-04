//! The import: review (and preview) an upload with my choices, start it,
//! and follow its line.

use loco_rs::prelude::*;
use serde::Deserialize;

use crate::{
    dtos::imports::{ReviewRequest, StartRequest},
    models::{
        _entities::imports,
        access::{Access, Right},
        spreadsheet_import, users,
    },
};

#[derive(Debug, Deserialize)]
pub struct ViewParams {
    pub tz: Option<String>,
}

fn viewer(user: &users::Model, tz: Option<&str>) -> chrono_tz::Tz {
    user.time_zone
        .as_deref()
        .or(tz)
        .and_then(|z| z.parse().ok())
        .unwrap_or(chrono_tz::Tz::UTC)
}

#[debug_handler]
async fn review(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(upload): Path<String>,
    Json(req): Json<ReviewRequest>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let review = spreadsheet_import::review(
        &ctx,
        &auth.user,
        &access,
        &upload,
        &req.choices,
        &req.browser,
    )
    .await?;
    format::json(review)
}

#[debug_handler]
async fn start(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Json(req): Json<StartRequest>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let line = spreadsheet_import::start(&ctx, &auth.user, &access, &req).await?;
    let tz = viewer(&auth.user, req.browser.time_zone.as_deref());
    format::json(spreadsheet_import::line_view(&ctx, &access, line, tz).await?)
}

#[debug_handler]
async fn show(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
    Query(params): Query<ViewParams>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let line = imports::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let mine = line.created_by == auth.user.id;
    let viewer_of_table = line.table_id.is_some_and(|t| access.can(t, Right::View));
    if !(mine || viewer_of_table || access.is_admin()) {
        return Err(Error::NotFound);
    }
    let tz = viewer(&auth.user, params.tz.as_deref());
    format::json(spreadsheet_import::line_view(&ctx, &access, line, tz).await?)
}

/// The app's Imports page: every import, for admins.
#[debug_handler]
async fn index(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Query(params): Query<ViewParams>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let tz = viewer(&auth.user, params.tz.as_deref());
    format::json(spreadsheet_import::history::all_lines(&ctx, &access, tz).await?)
}

/// The original file, exactly as uploaded.
#[debug_handler]
async fn original(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let (name, bytes) = spreadsheet_import::history::original(&ctx, &access, id).await?;
    let safe: String = name.chars().filter(|c| !matches!(c, '"' | '\\' | '\r' | '\n')).collect();
    Response::builder()
        .header("content-type", "application/octet-stream")
        .header("content-disposition", format!("attachment; filename=\"{safe}\""))
        .body(axum::body::Body::from(bytes))
        .map_err(|e| Error::Message(e.to_string()))
}

/// What undoing would do.
#[debug_handler]
async fn undo_warning(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    format::json(spreadsheet_import::undo::warning(&ctx, &access, id).await?)
}

/// Undoes an import.
#[debug_handler]
async fn undo(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
    Query(params): Query<ViewParams>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let line = spreadsheet_import::undo::undo(&ctx, &access, &auth.user, id).await?;
    let tz = viewer(&auth.user, params.tz.as_deref());
    format::json(spreadsheet_import::line_view(&ctx, &access, line, tz).await?)
}

/// Run again an interrupted import, from its stored file and choices.
#[debug_handler]
async fn run_again(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
    Query(params): Query<ViewParams>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let line = spreadsheet_import::run::run_again(&ctx, &access, id).await?;
    let tz = viewer(&auth.user, params.tz.as_deref());
    format::json(spreadsheet_import::line_view(&ctx, &access, line, tz).await?)
}

/// "Import into Suppliers" after someone took the name first: the stored
/// file becomes a new upload of mine, to import into that table.
#[debug_handler]
async fn upload_again(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
) -> Result<Response> {
    let line = imports::Entity::find_by_id(id).one(&ctx.db).await?.ok_or(Error::NotFound)?;
    if line.created_by != auth.user.id {
        return Err(Error::NotFound);
    }
    let bytes: Vec<u8> = ctx
        .storage
        .download(&std::path::PathBuf::from(&line.original_key))
        .await
        .map_err(|e| Error::Message(e.to_string()))?;
    let upload = crate::models::uploads::Model::create(&ctx, auth.user.id, &line.file_name, bytes.into()).await?;
    format::json(crate::controllers::uploads::upload_view(&ctx, &upload).await?)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/imports")
        .add("/review/{upload}", post(review))
        .add("/", post(start))
        .add("/", get(index))
        .add("/{id}", get(show))
        .add("/{id}/original", get(original))
        .add("/{id}/undo", get(undo_warning))
        .add("/{id}/undo", post(undo))
        .add("/{id}/run-again", post(run_again))
        .add("/{id}/upload-again", post(upload_again))
}
