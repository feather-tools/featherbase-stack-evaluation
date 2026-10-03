//! See past imports: a table's history lines (anyone who can view the
//! table), every line (admins), and the original file (people who can edit
//! the table). Lines are kept forever, even when the table is removed.

use loco_rs::prelude::*;
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder};

use super::run::line_view;
use crate::{
    dtos::imports::ImportLineView,
    models::{
        _entities::{imports, tables},
        access::{Access, Right},
    },
};

fn forbidden() -> Error {
    Error::CustomError(
        axum::http::StatusCode::FORBIDDEN,
        loco_rs::controller::ErrorDetail::new("forbidden", "You don't have the right to do that."),
    )
}

/// A table's imports, newest first.
///
/// # Errors
/// 404 when I can't view the table.
pub async fn table_lines(
    ctx: &AppContext,
    access: &Access,
    table_id: i64,
    viewer: chrono_tz::Tz,
) -> Result<Vec<ImportLineView>> {
    let table = tables::Entity::find_by_id(table_id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    access.require(&table, Right::View)?;
    let lines = imports::Entity::find()
        .filter(imports::Column::TableId.eq(table_id))
        .order_by_desc(imports::Column::Id)
        .all(&ctx.db)
        .await?;
    let mut out = Vec::with_capacity(lines.len());
    for line in lines {
        out.push(line_view(ctx, access, line, viewer).await?);
    }
    Ok(out)
}

/// Every import, newest first: the app's Imports page, for admins.
///
/// # Errors
/// 403 for someone who isn't an admin.
pub async fn all_lines(ctx: &AppContext, access: &Access, viewer: chrono_tz::Tz) -> Result<Vec<ImportLineView>> {
    if !access.is_admin() {
        return Err(forbidden());
    }
    let lines = imports::Entity::find()
        .order_by_desc(imports::Column::Id)
        .all(&ctx.db)
        .await?;
    let mut out = Vec::with_capacity(lines.len());
    for line in lines {
        out.push(line_view(ctx, access, line, viewer).await?);
    }
    Ok(out)
}

/// The original file, exactly as uploaded, and its name.
///
/// # Errors
/// 404 when I can't see the line; 403 when I can't edit its table.
pub async fn original(ctx: &AppContext, access: &Access, import_id: i64) -> Result<(String, Vec<u8>)> {
    let line = imports::Entity::find_by_id(import_id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let Some(table_id) = line.table_id else {
        return Err(if access.is_admin() || line.created_by == access.user_id { forbidden() } else { Error::NotFound });
    };
    if !access.can(table_id, Right::View) {
        return Err(Error::NotFound);
    }
    if !access.can(table_id, Right::Edit) {
        return Err(forbidden());
    }
    let bytes: Vec<u8> = ctx
        .storage
        .download(&std::path::PathBuf::from(&line.original_key))
        .await
        .map_err(|e| Error::Message(e.to_string()))?;
    Ok((line.file_name, bytes))
}
