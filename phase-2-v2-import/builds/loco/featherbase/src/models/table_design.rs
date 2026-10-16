//! Modules, tables and columns, and the real database table behind each.
//!
//! The only module that changes table structure. Each user table is a real
//! table `data.t_<table id>`, each column `c_<column id>`; identifiers are
//! built only from integer ids and all DDL is built with sea-query, which
//! quotes them. Names people type live only as data in `tables`/`columns`.
//! A key or unique text column has a hidden `k_<column id>` holding
//! `normalise_key` of the value, with the unique index on it.

use loco_rs::prelude::*;
use sea_orm::{
    sea_query::{
        Alias, ColumnDef, Expr, ExprTrait, ForeignKey, ForeignKeyAction, Func, Index, IntoTableRef,
        Table, TableRef,
    },
    ActiveValue::Set,
    ColumnTrait, ConnectionTrait, EntityTrait, QueryFilter, QueryOrder,
};
use serde_json::json;

use super::_entities::{columns, table_rights, tables};
use crate::spreadsheet::{
    cell_values::{ColumnSpec, ColumnType, Decimals},
    formats::{Currency, DateOrder, TimePrecision},
};

/// The schema holding every runtime table.
pub const DATA_SCHEMA: &str = "data";

/// `data.t_<id>`.
#[must_use]
pub fn table_ref(table_id: i64) -> TableRef {
    (Alias::new(DATA_SCHEMA), Alias::new(format!("t_{table_id}"))).into_table_ref()
}

#[must_use]
pub fn value_column(column_id: i64) -> Alias {
    Alias::new(format!("c_{column_id}"))
}

#[must_use]
pub fn key_column(column_id: i64) -> Alias {
    Alias::new(format!("k_{column_id}"))
}

/// One column of a table, with how it reads and shows values.
#[derive(Clone, Debug)]
pub struct ColumnInfo {
    pub id: i64,
    pub name: String,
    pub spec: ColumnSpec,
    pub required: bool,
    pub unique: bool,
    pub key: bool,
}

impl ColumnInfo {
    /// Whether this column's uniqueness is held in a hidden `k_` column.
    #[must_use]
    pub fn has_key_text(&self) -> bool {
        self.unique && self.spec.kind.is_textual()
    }
}

/// A table and its columns, as stored.
#[derive(Clone, Debug)]
pub struct TableDef {
    pub table: tables::Model,
    pub columns: Vec<ColumnInfo>,
}

fn spec_of(c: &columns::Model) -> ColumnSpec {
    let kind = ColumnType::from_label(&c.col_type).unwrap_or(ColumnType::Text);
    ColumnSpec {
        kind,
        decimals: c
            .decimal_places
            .and_then(|d| u32::try_from(d).ok())
            .map_or(Decimals::General, Decimals::Places),
        currency: c.currency.as_deref().and_then(Currency::from_marker),
        date_display: c
            .date_order
            .as_deref()
            .and_then(|o| serde_json::from_value(json!(o)).ok())
            .unwrap_or(DateOrder::DayMonth),
        time_shown_to: c
            .time_shown_to
            .as_deref()
            .and_then(|o| serde_json::from_value(json!(o)).ok())
            .unwrap_or(TimePrecision::Minutes),
        link_to: c.link_to_table_id,
        options: c
            .options
            .as_ref()
            .and_then(|o| serde_json::from_value(o.clone()).ok())
            .unwrap_or_default(),
    }
}

impl TableDef {
    /// Loads a table and its columns.
    ///
    /// # Errors
    /// `EntityNotFound` when there is no such table.
    pub async fn load<C: ConnectionTrait>(db: &C, table_id: i64) -> ModelResult<Self> {
        let table = tables::Entity::find_by_id(table_id)
            .one(db)
            .await?
            .ok_or(ModelError::EntityNotFound)?;
        let columns = columns::Entity::find()
            .filter(columns::Column::TableId.eq(table_id))
            .order_by_asc(columns::Column::Position)
            .all(db)
            .await?
            .into_iter()
            .map(|c| ColumnInfo {
                id: c.id,
                name: c.name.clone(),
                spec: spec_of(&c),
                required: c.required,
                unique: c.is_unique,
                key: table.key_column_id == Some(c.id),
            })
            .collect();
        Ok(Self { table, columns })
    }

    #[must_use]
    pub fn display_column(&self) -> Option<&ColumnInfo> {
        self.table
            .display_column_id
            .and_then(|id| self.columns.iter().find(|c| c.id == id))
    }
}

/// A column to create.
#[derive(Clone, Debug)]
pub struct NewColumn {
    pub name: String,
    pub spec: ColumnSpec,
    pub required: bool,
    pub unique: bool,
    pub key: bool,
    pub display: bool,
}

/// Why a table can't be created.
#[derive(Debug)]
pub enum CreateProblem {
    NameTaken {
        module_name: String,
        table_name: String,
        existing_id: i64,
    },
    Db(DbErr),
}

impl From<DbErr> for CreateProblem {
    fn from(e: DbErr) -> Self {
        Self::Db(e)
    }
}

/// The live table in a module whose name equals `name`, ignoring letter case.
///
/// # Errors
/// On a database error.
pub async fn find_by_name<C: ConnectionTrait>(
    db: &C,
    module_id: i64,
    name: &str,
) -> Result<Option<tables::Model>, DbErr> {
    tables::Entity::find()
        .filter(tables::Column::ModuleId.eq(module_id))
        .filter(tables::Column::DeletedAt.is_null())
        .filter(Func::lower(Expr::col(tables::Column::Name)).eq(name.to_lowercase()))
        .one(db)
        .await
}

/// Creates a table, its columns and its real database table, and makes the
/// creator its owner. Runs inside the caller's transaction, so a failed
/// import leaves no trace of it.
///
/// # Errors
/// `NameTaken` when the module already has a live table with that name.
pub async fn create_table<C: ConnectionTrait>(
    db: &C,
    owner_id: i64,
    module_id: i64,
    module_name: &str,
    name: &str,
    new_columns: &[NewColumn],
) -> Result<TableDef, CreateProblem> {
    if let Some(existing) = find_by_name(db, module_id, name).await? {
        return Err(CreateProblem::NameTaken {
            module_name: module_name.to_string(),
            table_name: existing.name,
            existing_id: existing.id,
        });
    }
    let table = tables::ActiveModel {
        name: Set(name.to_string()),
        module_id: Set(module_id),
        owner_id: Set(Some(owner_id)),
        design_version: Set(1),
        ..Default::default()
    }
    .insert(db)
    .await?;

    let mut infos = Vec::new();
    let mut key_id = None;
    let mut display_id = None;
    for (i, c) in new_columns.iter().enumerate() {
        let model = insert_column(db, table.id, i64::try_from(i).unwrap_or(i64::MAX) + 1, c).await?;
        if c.key {
            key_id = Some(model.id);
        }
        if c.display {
            display_id = Some(model.id);
        }
        infos.push(ColumnInfo {
            id: model.id,
            name: model.name.clone(),
            spec: c.spec.clone(),
            required: c.required || c.key,
            unique: c.unique || c.key,
            key: c.key,
        });
    }
    let mut active: tables::ActiveModel = table.into();
    active.key_column_id = Set(key_id);
    active.display_column_id = Set(display_id);
    let table = active.update(db).await?;

    table_rights::ActiveModel {
        table_id: Set(table.id),
        user_id: Set(owner_id),
        can_view: Set(true),
        can_add: Set(true),
        can_edit: Set(true),
        can_change_columns: Set(true),
        is_owner: Set(true),
        ..Default::default()
    }
    .insert(db)
    .await?;

    create_real_table(db, table.id, &infos).await?;
    Ok(TableDef {
        table,
        columns: infos,
    })
}

/// The `columns` row for a column to create.
async fn insert_column<C: ConnectionTrait>(
    db: &C,
    table_id: i64,
    position: i64,
    c: &NewColumn,
) -> Result<columns::Model, DbErr> {
    columns::ActiveModel {
        table_id: Set(table_id),
        position: Set(position),
        name: Set(c.name.clone()),
        col_type: Set(c.spec.kind.label().to_string()),
        required: Set(c.required || c.key),
        is_unique: Set(c.unique || c.key),
        decimal_places: Set(match c.spec.decimals {
            Decimals::General => None,
            Decimals::Places(p) => Some(i64::from(p)),
        }),
        currency: Set(match c.spec.kind {
            ColumnType::Currency => c.spec.currency.map(|cur| cur.symbol().to_string()),
            _ => None,
        }),
        date_order: Set(Some(c.spec.date_display.label().to_string())),
        options: Set((!c.spec.options.is_empty()).then(|| json!(c.spec.options))),
        link_to_table_id: Set(c.spec.link_to.filter(|_| c.spec.kind == ColumnType::Link)),
        time_shown_to: Set(Some(
            serde_json::to_value(c.spec.time_shown_to)
                .ok()
                .and_then(|v| v.as_str().map(ToString::to_string))
                .unwrap_or_else(|| "minutes".into()),
        )),
        ..Default::default()
    }
    .insert(db)
    .await
}

/// Adds an optional, non-unique column to an existing table (after the
/// caller's table lock), last in order.
///
/// # Errors
/// On a database error.
pub async fn add_column<C: ConnectionTrait>(
    db: &C,
    table_id: i64,
    column: &NewColumn,
) -> Result<ColumnInfo, DbErr> {
    change_design(db, table_id).await?;
    let last = columns::Entity::find()
        .filter(columns::Column::TableId.eq(table_id))
        .order_by_desc(columns::Column::Position)
        .one(db)
        .await?
        .map_or(0, |c| c.position);
    let optional = NewColumn {
        required: false,
        unique: false,
        key: false,
        display: false,
        ..column.clone()
    };
    let model = insert_column(db, table_id, last + 1, &optional).await?;
    let info = ColumnInfo {
        id: model.id,
        name: model.name,
        spec: column.spec.clone(),
        required: false,
        unique: false,
        key: false,
    };
    let mut alter = Table::alter();
    alter.table(table_ref(table_id)).add_column(column_def(&info));
    db.execute(&alter).await?;
    if let (ColumnType::Link, Some(target)) = (info.spec.kind, info.spec.link_to) {
        let fk = ForeignKey::create()
            .name(format!("t_{table_id}_l_{}", info.id))
            .from(table_ref(table_id), value_column(info.id))
            .to(table_ref(target), Alias::new("id"))
            .on_delete(ForeignKeyAction::Restrict)
            .on_update(ForeignKeyAction::Restrict)
            .to_owned();
        db.execute(&fk).await?;
    }
    Ok(info)
}

fn column_def(column: &ColumnInfo) -> ColumnDef {
    let mut def = ColumnDef::new(value_column(column.id));
    match column.spec.kind {
        ColumnType::WholeNumber | ColumnType::Link => def.big_integer(),
        ColumnType::Number | ColumnType::Currency | ColumnType::Percent => def.decimal(),
        ColumnType::YesNo => def.boolean(),
        ColumnType::Date => def.date(),
        ColumnType::DateTime => def.timestamp_with_time_zone(),
        ColumnType::MultipleChoice => def.array(sea_orm::sea_query::ColumnType::Text),
        _ => def.text(),
    };
    def.null();
    def
}

async fn create_real_table<C: ConnectionTrait>(
    db: &C,
    table_id: i64,
    columns: &[ColumnInfo],
) -> Result<(), DbErr> {
    let mut create = Table::create();
    create
        .table(table_ref(table_id))
        .col(
            ColumnDef::new(Alias::new("id"))
                .big_integer()
                .not_null()
                .auto_increment()
                .primary_key(),
        )
        .col(
            ColumnDef::new(Alias::new("version"))
                .integer()
                .not_null()
                .default(1),
        )
        .col(
            ColumnDef::new(Alias::new("created_at"))
                .timestamp_with_time_zone()
                .not_null()
                .default(Expr::current_timestamp()),
        )
        .col(
            ColumnDef::new(Alias::new("created_by"))
                .big_integer()
                .null(),
        )
        .col(
            ColumnDef::new(Alias::new("updated_at"))
                .timestamp_with_time_zone()
                .not_null()
                .default(Expr::current_timestamp()),
        )
        .col(
            ColumnDef::new(Alias::new("updated_by"))
                .big_integer()
                .null(),
        );
    for column in columns {
        create.col(column_def(column));
        if column.has_key_text() {
            create.col(ColumnDef::new(key_column(column.id)).text().null());
        }
    }
    // Links point at the target's records and keep them: a record others
    // link to can't be removed (undo is refused, naming the linking rows).
    for column in columns.iter().filter(|c| c.spec.kind == ColumnType::Link) {
        if let Some(target) = column.spec.link_to {
            create.foreign_key(
                ForeignKey::create()
                    .name(format!("t_{table_id}_l_{}", column.id))
                    .from_col(value_column(column.id))
                    .to(table_ref(target), Alias::new("id"))
                    .on_delete(ForeignKeyAction::Restrict)
                    .on_update(ForeignKeyAction::Restrict),
            );
        }
    }
    db.execute(&create).await?;
    for column in columns.iter().filter(|c| c.unique) {
        let target = if column.has_key_text() {
            key_column(column.id)
        } else {
            value_column(column.id)
        };
        let index = Index::create()
            .name(format!("t_{table_id}_u_{}", column.id))
            .table(table_ref(table_id))
            .col(target)
            .unique()
            .to_owned();
        db.execute(&index).await?;
    }
    Ok(())
}

/// Locks a table's design for a change (the `tables` row, after the
/// caller's advisory table lock) and bumps its design version.
async fn change_design<C: ConnectionTrait>(db: &C, table_id: i64) -> Result<(), DbErr> {
    db.execute_raw(sea_orm::Statement::from_sql_and_values(
        sea_orm::DatabaseBackend::Postgres,
        "SELECT id FROM tables WHERE id = $1 FOR UPDATE",
        [table_id.into()],
    ))
    .await?;
    db.execute_raw(sea_orm::Statement::from_sql_and_values(
        sea_orm::DatabaseBackend::Postgres,
        "UPDATE tables SET design_version = design_version + 1, updated_at = now() WHERE id = $1",
        [table_id.into()],
    ))
    .await?;
    Ok(())
}

/// Adds an option to a choice column (unless one with that spelling,
/// ignoring letter case, is there).
///
/// # Errors
/// On a database error.
pub async fn add_option<C: ConnectionTrait>(
    db: &C,
    table_id: i64,
    column_id: i64,
    value: &str,
) -> Result<(), DbErr> {
    change_design(db, table_id).await?;
    let model = columns::Entity::find_by_id(column_id)
        .one(db)
        .await?
        .ok_or_else(|| DbErr::RecordNotFound("column".into()))?;
    let value = value.trim().to_string();
    let mut options: Vec<String> = model
        .options
        .as_ref()
        .and_then(|o| serde_json::from_value(o.clone()).ok())
        .unwrap_or_default();
    if !value.is_empty() && !options.iter().any(|o| o.to_lowercase() == value.to_lowercase()) {
        options.push(value);
    }
    let mut active: columns::ActiveModel = model.into();
    active.options = Set(Some(json!(options)));
    active.update(db).await?;
    Ok(())
}

/// Makes a Text column Long text (both are stored as text: a design change
/// only).
///
/// # Errors
/// On a database error.
pub async fn make_long_text<C: ConnectionTrait>(
    db: &C,
    table_id: i64,
    column_id: i64,
) -> Result<(), DbErr> {
    change_design(db, table_id).await?;
    let model = columns::Entity::find_by_id(column_id)
        .one(db)
        .await?
        .ok_or_else(|| DbErr::RecordNotFound("column".into()))?;
    let mut active: columns::ActiveModel = model.into();
    active.col_type = Set(ColumnType::LongText.label().to_string());
    active.update(db).await?;
    Ok(())
}

/// Why a design change (or undo) can't happen now.
fn import_running(table: &tables::Model) -> loco_rs::Error {
    loco_rs::Error::CustomError(
        axum::http::StatusCode::CONFLICT,
        loco_rs::controller::ErrorDetail::new(
            "conflict",
            format!("An import into {} is running; try again in a moment.", table.name),
        ),
    )
}

/// Begins a transaction that changes a table's design or undoes an import
/// into it: the table's lock shared, tried (a running import holds it
/// exclusively, so this is refused at once rather than waiting), then the
/// `tables` row.
///
/// # Errors
/// 409 "An import into <table> is running; try again in a moment."
pub async fn begin_change(
    db: &sea_orm::DatabaseConnection,
    table: &tables::Model,
) -> loco_rs::Result<sea_orm::DatabaseTransaction> {
    use sea_orm::TransactionTrait;
    let txn = db.begin().await?;
    txn.execute_unprepared("SET LOCAL lock_timeout = '3s'").await?;
    let row = txn
        .query_one_raw(sea_orm::Statement::from_sql_and_values(
            sea_orm::DatabaseBackend::Postgres,
            "SELECT pg_try_advisory_xact_lock_shared($1, $2)",
            [
                crate::models::spreadsheet_import::run::LOCK_TABLE.into(),
                i32::try_from(table.id).unwrap_or(i32::MAX).into(),
            ],
        ))
        .await?;
    let got = row.and_then(|r| r.try_get_by_index::<bool>(0).ok()).unwrap_or(false);
    if !got {
        return Err(import_running(table));
    }
    txn.execute_raw(sea_orm::Statement::from_sql_and_values(
        sea_orm::DatabaseBackend::Postgres,
        "SELECT id FROM tables WHERE id = $1 FOR UPDATE",
        [table.id.into()],
    ))
    .await?;
    Ok(txn)
}

/// Sends a table to the trash; its records and Rows to fix stay with it.
///
/// # Errors
/// On a database error.
pub async fn trash<C: ConnectionTrait>(db: &C, table_id: i64, by: i64) -> Result<(), DbErr> {
    db.execute_raw(sea_orm::Statement::from_sql_and_values(
        sea_orm::DatabaseBackend::Postgres,
        "UPDATE tables SET deleted_at = now(), deleted_by = $1, updated_at = now() WHERE id = $2 AND deleted_at IS NULL",
        [by.into(), table_id.into()],
    ))
    .await?;
    Ok(())
}

/// Brings a table back from the trash, unless its module has since got a
/// live table with the same name.
///
/// # Errors
/// `NameTaken` when the name is taken.
pub async fn restore<C: ConnectionTrait>(db: &C, table: &tables::Model, module_name: &str) -> Result<(), CreateProblem> {
    if let Some(existing) = find_by_name(db, table.module_id, &table.name).await? {
        return Err(CreateProblem::NameTaken {
            module_name: module_name.to_string(),
            table_name: existing.name,
            existing_id: existing.id,
        });
    }
    db.execute_raw(sea_orm::Statement::from_sql_and_values(
        sea_orm::DatabaseBackend::Postgres,
        "UPDATE tables SET deleted_at = NULL, deleted_by = NULL, updated_at = now() WHERE id = $1",
        [table.id.into()],
    ))
    .await?;
    Ok(())
}

/// Why a column can't be changed.
#[derive(Debug)]
pub enum ColumnProblem {
    IsKey,
    Gone,
    Db(DbErr),
}

impl From<DbErr> for ColumnProblem {
    fn from(e: DbErr) -> Self {
        Self::Db(e)
    }
}

/// Removes a column and its values (after the caller's table lock). The key
/// column can't be removed.
///
/// # Errors
/// `IsKey` for the key column; `Gone` for a column the table doesn't have.
pub async fn remove_column<C: ConnectionTrait>(db: &C, table_id: i64, column_id: i64) -> Result<(), ColumnProblem> {
    let model = columns::Entity::find_by_id(column_id)
        .one(db)
        .await?
        .filter(|c| c.table_id == table_id)
        .ok_or(ColumnProblem::Gone)?;
    let table = tables::Entity::find_by_id(table_id).one(db).await?.ok_or(ColumnProblem::Gone)?;
    if table.key_column_id == Some(column_id) {
        return Err(ColumnProblem::IsKey);
    }
    change_design(db, table_id).await?;
    if table.display_column_id == Some(column_id) {
        db.execute_raw(sea_orm::Statement::from_sql_and_values(
            sea_orm::DatabaseBackend::Postgres,
            "UPDATE tables SET display_column_id = NULL WHERE id = $1",
            [table_id.into()],
        ))
        .await?;
    }
    let mut alter = Table::alter();
    alter.table(table_ref(table_id)).drop_column(value_column(column_id));
    if model.is_unique && ColumnType::from_label(&model.col_type).is_some_and(ColumnType::is_textual) {
        alter.drop_column(key_column(column_id));
    }
    db.execute(&alter).await?;
    columns::Entity::delete_by_id(column_id).exec(db).await?;
    Ok(())
}

/// Makes a column required or optional. Existing records keep their values;
/// the rule applies to rows saved from now on.
///
/// # Errors
/// `Gone` for a column the table doesn't have.
pub async fn set_required<C: ConnectionTrait>(db: &C, table_id: i64, column_id: i64, required: bool) -> Result<(), ColumnProblem> {
    let model = columns::Entity::find_by_id(column_id)
        .one(db)
        .await?
        .filter(|c| c.table_id == table_id)
        .ok_or(ColumnProblem::Gone)?;
    change_design(db, table_id).await?;
    let mut active: columns::ActiveModel = model.into();
    active.required = Set(required);
    active.update(db).await?;
    Ok(())
}

/// Begins an undo's transaction: the table's lock taken exclusively,
/// waiting up to 3 s, so an import into the table or one linking to it
/// (which hold it) finishes first and its links are counted; then the
/// `tables` row.
///
/// # Errors
/// 409 "An import into or linking to <table> is running; try again in a
/// moment." when the wait runs out.
pub async fn begin_undo(
    db: &sea_orm::DatabaseConnection,
    table: &tables::Model,
) -> loco_rs::Result<sea_orm::DatabaseTransaction> {
    use sea_orm::TransactionTrait;
    let txn = db.begin().await?;
    txn.execute_unprepared("SET LOCAL lock_timeout = '3s'").await?;
    let locked = txn
        .execute_raw(sea_orm::Statement::from_sql_and_values(
            sea_orm::DatabaseBackend::Postgres,
            "SELECT pg_advisory_xact_lock($1, $2)",
            [
                crate::models::spreadsheet_import::run::LOCK_TABLE.into(),
                i32::try_from(table.id).unwrap_or(i32::MAX).into(),
            ],
        ))
        .await;
    if let Err(e) = locked {
        let text = e.to_string();
        if text.contains("55P03") || text.contains("lock timeout") {
            drop(txn);
            // V16: an import into the table holds its lock exclusively; one
            // that links to it holds it shared.
            let into = db
                .query_one_raw(sea_orm::Statement::from_sql_and_values(
                    sea_orm::DatabaseBackend::Postgres,
                    "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' AND classid = $1 AND objid = $2 \
                     AND objsubid = 2 AND granted AND mode = 'ExclusiveLock'",
                    [
                        i64::from(crate::models::spreadsheet_import::run::LOCK_TABLE).into(),
                        table.id.into(),
                    ],
                ))
                .await?
                .and_then(|r| r.try_get_by_index::<i64>(0).ok())
                .unwrap_or(0)
                > 0;
            let said = if into {
                format!("An import into {} is running; try again in a moment.", table.name)
            } else {
                format!("An import linking to {} is running; try again in a moment.", table.name)
            };
            return Err(loco_rs::Error::CustomError(
                axum::http::StatusCode::CONFLICT,
                loco_rs::controller::ErrorDetail::new("conflict", said),
            ));
        }
        return Err(e.into());
    }
    txn.execute_raw(sea_orm::Statement::from_sql_and_values(
        sea_orm::DatabaseBackend::Postgres,
        "SELECT id FROM tables WHERE id = $1 FOR UPDATE",
        [table.id.into()],
    ))
    .await?;
    Ok(txn)
}
