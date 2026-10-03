//! The read-only table view: columns and a page of records, shown the way
//! each column shows values, in my time zone.

use loco_rs::prelude::*;
use serde::Deserialize;

use crate::{
    dtos::tables::{ColumnHeader, RecordView, TableView},
    models::{
        _entities::modules,
        access::{Access, Right},
        records,
        table_design::TableDef,
        users,
    },
    spreadsheet::cell_values,
};

#[derive(Debug, Deserialize)]
pub struct PageParams {
    pub page: Option<u64>,
    pub page_size: Option<u64>,
    pub tz: Option<String>,
}

#[debug_handler]
async fn show(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
    Query(params): Query<PageParams>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let table = TableDef::load(&ctx.db, id)
        .await
        .map_err(|_| Error::NotFound)?;
    access.require(&table.table, Right::View)?;
    let module = modules::Entity::find_by_id(table.table.module_id)
        .one(&ctx.db)
        .await?
        .map(|m| m.name)
        .unwrap_or_default();
    let page = params.page.unwrap_or(1).max(1);
    let page_size = params.page_size.unwrap_or(50).clamp(1, 500);
    let viewer = auth
        .user
        .time_zone
        .as_deref()
        .or(params.tz.as_deref())
        .and_then(|z| z.parse().ok())
        .unwrap_or(chrono_tz::Tz::UTC);
    let (rows, total) = records::list(&ctx.db, &table, (page - 1) * page_size, page_size).await?;
    let display_id = table.table.display_column_id;
    format::json(TableView {
        id: table.table.id,
        name: table.table.name.clone(),
        module,
        columns: table
            .columns
            .iter()
            .map(|c| ColumnHeader {
                id: c.id,
                name: c.name.clone(),
                col_type: c.spec.kind.label().to_string(),
                required: c.required,
                unique: c.unique,
                key: c.key,
                display: display_id == Some(c.id),
            })
            .collect(),
        records: rows
            .into_iter()
            .map(|r| RecordView {
                id: r.id,
                version: r.version,
                cells: r
                    .values
                    .iter()
                    .zip(&table.columns)
                    .map(|(v, c)| {
                        v.as_ref()
                            .map(|v| cell_values::display(v, &c.spec, viewer))
                            .unwrap_or_default()
                    })
                    .collect(),
            })
            .collect(),
        total,
        page,
        page_size,
    })
}

pub fn routes() -> Routes {
    Routes::new().prefix("api/tables").add("/{id}", get(show))
}
