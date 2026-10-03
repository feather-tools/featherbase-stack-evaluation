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
    let display_index = table.columns.iter().position(|c| Some(c.id) == display_id);
    // Links show as the linked record shows.
    let mut link_labels: std::collections::HashMap<usize, std::collections::HashMap<i64, String>> =
        std::collections::HashMap::new();
    for (i, column) in table.columns.iter().enumerate() {
        let Some(target_id) = column.spec.link_to else {
            continue;
        };
        let ids: Vec<i64> = rows
            .iter()
            .filter_map(|r| match r.values[i] {
                Some(cell_values::Value::Link(id)) => Some(id),
                _ => None,
            })
            .collect();
        if let Ok(target) = TableDef::load(&ctx.db, target_id).await {
            link_labels.insert(i, records::labels(&ctx.db, &target, &ids).await?);
        }
    }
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
            .map(|r| {
                let cells: Vec<String> = r
                    .values
                    .iter()
                    .zip(&table.columns)
                    .enumerate()
                    .map(|(i, (v, c))| match (v, link_labels.get(&i)) {
                        (Some(cell_values::Value::Link(id)), Some(labels)) => {
                            labels.get(id).cloned().unwrap_or_default()
                        }
                        (Some(v), _) => cell_values::display(v, &c.spec, viewer),
                        (None, _) => String::new(),
                    })
                    .collect();
                RecordView {
                    id: r.id,
                    version: r.version,
                    shown_as: display_index
                        .and_then(|i| cells.get(i).cloned())
                        .unwrap_or_else(|| format!("#{}", r.id)),
                    cells,
                }
            })
            .collect(),
        total,
        rows_to_fix_open: crate::models::rows_to_fix::open_count(&ctx.db, table.table.id).await?,
        can_remove: access.can(table.table.id, Right::Own),
        page,
        page_size,
    })
}

#[derive(Debug, Deserialize)]
pub struct SearchParams {
    pub search: Option<String>,
}

/// Tables I can add records to or edit, from every module, whose name
/// contains the search text.
#[debug_handler]
async fn index(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Query(params): Query<SearchParams>,
) -> Result<Response> {
    use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder};

    use crate::{
        dtos::imports::TableRefView,
        models::_entities::{modules as m, tables as t},
    };
    let access = Access::load(&ctx.db, &auth.user).await?;
    let needle = params.search.unwrap_or_default().to_lowercase();
    let modules: std::collections::HashMap<i64, String> = m::Entity::find()
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|m| (m.id, m.name))
        .collect();
    let found: Vec<TableRefView> = t::Entity::find()
        .filter(t::Column::DeletedAt.is_null())
        .order_by_asc(t::Column::Name)
        .all(&ctx.db)
        .await?
        .into_iter()
        .filter(|t| t.name.to_lowercase().contains(&needle))
        .filter(|t| access.can(t.id, Right::Add) || access.can(t.id, Right::Edit))
        .map(|t| TableRefView {
            id: t.id,
            module: modules.get(&t.module_id).cloned().unwrap_or_default(),
            name: t.name,
            matching: String::new(),
        })
        .collect();
    format::json(found)
}

#[debug_handler]
async fn imports_of(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
    Query(params): Query<PageParams>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let viewer = viewer_of(&auth.user, params.tz.as_deref());
    format::json(crate::models::spreadsheet_import::history::table_lines(&ctx, &access, id, viewer).await?)
}

fn viewer_of(user: &users::Model, tz: Option<&str>) -> chrono_tz::Tz {
    user.time_zone
        .as_deref()
        .or(tz)
        .and_then(|z| z.parse().ok())
        .unwrap_or(chrono_tz::Tz::UTC)
}

fn not_allowed() -> Error {
    Error::CustomError(
        axum::http::StatusCode::FORBIDDEN,
        loco_rs::controller::ErrorDetail::new("forbidden", "You don't have the right to do that."),
    )
}

/// Removes a table: it goes to the trash (its owner or an admin).
#[debug_handler]
async fn remove(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
) -> Result<Response> {
    use sea_orm::EntityTrait;
    let access = Access::load(&ctx.db, &auth.user).await?;
    let table = crate::models::_entities::tables::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    access.require(&table, Right::View)?;
    if !access.can(id, Right::Own) {
        return Err(not_allowed());
    }
    let txn = crate::models::table_design::begin_change(&ctx.db, &table).await?;
    crate::models::table_design::trash(&txn, id, auth.user.id).await?;
    txn.commit().await?;
    format::json(serde_json::json!({ "removed": true }))
}

/// Brings a table back from the trash (its owner or an admin).
#[debug_handler]
async fn restore(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Path(id): Path<i64>,
) -> Result<Response> {
    use sea_orm::EntityTrait;
    let access = Access::load(&ctx.db, &auth.user).await?;
    let table = crate::models::_entities::tables::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    if !(access.is_admin() || access.can(id, Right::Own)) {
        return Err(Error::NotFound);
    }
    let module = modules::Entity::find_by_id(table.module_id)
        .one(&ctx.db)
        .await?
        .map(|m| m.name)
        .unwrap_or_default();
    let txn = crate::models::table_design::begin_change(&ctx.db, &table).await?;
    match crate::models::table_design::restore(&txn, &table, &module).await {
        Ok(()) => {}
        Err(crate::models::table_design::CreateProblem::NameTaken { module_name, table_name, .. }) => {
            return Err(Error::CustomError(
                axum::http::StatusCode::CONFLICT,
                loco_rs::controller::ErrorDetail::new(
                    "conflict",
                    format!("{module_name} already has a table called {table_name}."),
                ),
            ))
        }
        Err(crate::models::table_design::CreateProblem::Db(e)) => return Err(e.into()),
    }
    txn.commit().await?;
    format::json(serde_json::json!({ "restored": true }))
}

/// Tables in the trash I may restore (mine, or all for an admin).
#[debug_handler]
async fn trash(auth: auth::JWTWithUser<users::Model>, State(ctx): State<AppContext>) -> Result<Response> {
    use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder};

    use crate::{dtos::imports::TableRefView, models::_entities::tables as t};
    let access = Access::load(&ctx.db, &auth.user).await?;
    let modules: std::collections::HashMap<i64, String> = modules::Entity::find()
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|m| (m.id, m.name))
        .collect();
    let found: Vec<TableRefView> = t::Entity::find()
        .filter(t::Column::DeletedAt.is_not_null())
        .order_by_asc(t::Column::Name)
        .all(&ctx.db)
        .await?
        .into_iter()
        .filter(|t| access.is_admin() || access.can(t.id, Right::Own))
        .map(|t| TableRefView {
            id: t.id,
            module: modules.get(&t.module_id).cloned().unwrap_or_default(),
            name: t.name,
            matching: String::new(),
        })
        .collect();
    format::json(found)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/tables")
        .add("/", get(index))
        .add("/trash", get(trash))
        .add("/{id}", get(show))
        .add("/{id}", delete(remove))
        .add("/{id}/restore", post(restore))
        .add("/{id}/imports", get(imports_of))
}
