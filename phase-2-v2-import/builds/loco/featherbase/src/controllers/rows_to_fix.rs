//! Rows to fix: the list of a table's waiting rows, fixing a row, group
//! fixes, discarding, and the export.

use axum::http::header;
use loco_rs::prelude::*;

use crate::{
    dtos::{
        imports::BrowserSettings,
        rows_to_fix::{DiscardRequest, EditRequest, GroupFixRequest},
    },
    models::{
        access::Access,
        rows_to_fix::{self, Filter},
        spreadsheet_import::review::user_settings,
        users,
    },
    spreadsheet::cell_values::ReadingChoices,
};

/// Typed text in a column the import didn't fill is read with my settings.
fn my_reading(user: &users::Model) -> ReadingChoices {
    let me = user_settings(user, &BrowserSettings::default());
    ReadingChoices {
        time_zone: me.time_zone,
        text_date_order: me.date_order,
        country: me.country,
        ..ReadingChoices::default()
    }
}

#[debug_handler]
async fn list(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(table): Path<i64>,
    Query(filter): Query<Filter>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let browser = BrowserSettings {
        time_zone: filter.tz.clone(),
        ..BrowserSettings::default()
    };
    let viewer = user_settings(&auth.user, &browser).time_zone;
    format::json(rows_to_fix::list(&ctx.db, &access, table, &filter, viewer).await?)
}

#[derive(Debug, serde::Deserialize)]
pub struct AssignRequest {
    pub rows: Vec<i64>,
    pub user_id: i64,
}

#[derive(Debug, serde::Deserialize)]
pub struct CommentRequest {
    pub text: String,
}

#[debug_handler]
async fn assignees(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(table): Path<i64>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    format::json(rows_to_fix::assignees(&ctx.db, &access, table).await?)
}

#[debug_handler]
async fn assign(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(table): Path<i64>,
    Json(req): Json<AssignRequest>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let n = rows_to_fix::assign(&ctx.db, &access, table, &req.rows, req.user_id).await?;
    format::json(serde_json::json!({ "assigned": n }))
}

#[debug_handler]
async fn comment(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
    Json(req): Json<CommentRequest>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    rows_to_fix::comment(&ctx.db, &access, &auth.user, id, &req.text).await?;
    format::json(serde_json::json!({ "commented": true }))
}

#[debug_handler]
async fn edit(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
    Json(req): Json<EditRequest>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let mine = my_reading(&auth.user);
    format::json(
        rows_to_fix::edit(
            &ctx.db,
            &access,
            &auth.user,
            &mine,
            id,
            req.version,
            &req.cells,
        )
        .await?,
    )
}

#[debug_handler]
async fn save(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let mine = my_reading(&auth.user);
    format::json(rows_to_fix::save(&ctx.db, &access, &auth.user, &mine, id).await?)
}

#[debug_handler]
async fn discard(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
    Json(req): Json<DiscardRequest>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    format::json(rows_to_fix::discard(&ctx.db, &access, &auth.user, id, &req.reason).await?)
}

#[debug_handler]
async fn group_fix(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(table): Path<i64>,
    Json(req): Json<GroupFixRequest>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let mine = my_reading(&auth.user);
    let saved = rows_to_fix::group_fix(&ctx.db, &access, &auth.user, &mine, table, &req).await?;
    format::json(serde_json::json!({ "saved": saved }))
}

#[debug_handler]
async fn export(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(table): Path<i64>,
    Query(filter): Query<Filter>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let bytes = rows_to_fix::export(&ctx.db, &access, table, &filter).await?;
    Ok((
        [
            (
                header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            ),
            (
                header::CONTENT_DISPOSITION,
                "attachment; filename=\"rows-to-fix.xlsx\"",
            ),
        ],
        bytes,
    )
        .into_response())
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/tables/{table}/rows-to-fix", get(list))
        .add("/tables/{table}/rows-to-fix/fixes", post(group_fix))
        .add("/tables/{table}/rows-to-fix/export", get(export))
        .add("/rows-to-fix/{id}", patch(edit))
        .add("/rows-to-fix/{id}/save", post(save))
        .add("/rows-to-fix/{id}/discard", post(discard))
        .add("/rows-to-fix/{id}/comments", post(comment))
        .add("/tables/{table}/rows-to-fix/assignees", get(assignees))
        .add("/tables/{table}/rows-to-fix/assign", post(assign))
}
