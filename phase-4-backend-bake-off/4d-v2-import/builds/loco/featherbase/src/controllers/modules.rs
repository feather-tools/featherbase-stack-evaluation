//! Modules and the tables I can see in each.

use loco_rs::prelude::*;
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder};

use crate::{
    dtos::tables::{ModuleView, TableSummary},
    models::{
        _entities::{modules, tables},
        access::{Access, Right},
        users,
    },
};

#[debug_handler]
async fn index(
    auth: auth::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let access = Access::load(&ctx.db, &auth.user).await?;
    let all_tables = tables::Entity::find()
        .filter(tables::Column::DeletedAt.is_null())
        .order_by_asc(tables::Column::Name)
        .all(&ctx.db)
        .await?;
    let views: Vec<ModuleView> = modules::Entity::find()
        .order_by_asc(modules::Column::Name)
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|m| ModuleView {
            id: m.id,
            can_create_tables: access.can_create_tables(m.id),
            can_import: access.can_create_tables(m.id)
                || all_tables
                    .iter()
                    .any(|t| t.module_id == m.id && (access.can(t.id, Right::Add) || access.can(t.id, Right::Edit))),
            tables: all_tables
                .iter()
                .filter(|t| t.module_id == m.id && access.can(t.id, Right::View))
                .map(|t| TableSummary {
                    id: t.id,
                    name: t.name.clone(),
                })
                .collect(),
            name: m.name,
        })
        .collect();
    format::json(views)
}

pub fn routes() -> Routes {
    Routes::new().prefix("api/modules").add("/", get(index))
}
