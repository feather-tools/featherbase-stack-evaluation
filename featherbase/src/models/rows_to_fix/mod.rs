//! Rows to fix: every row that couldn't join a table waits here, with its
//! original cells, its current cells, its problems and what it will do once
//! it fits. Fixing re-reads a cell with the choices its import made, re-checks
//! the table's rules, and saves through `records::save`, the one row-save path.
//!
//! The interface is module-level functions: `insert` (from an import),
//! `list`, `edit`, `save`, `discard`, `group_fix`, `export` and `recheck`.
//! Each cell keeps what the file held; reading and the table's rules go
//! through the same reader and checker the import uses (`cell_values::read`,
//! `table_rules::check`), so a re-check can never read a value differently.

use std::collections::{BTreeMap, HashMap};

pub use super::_entities::rows_to_fix::{ActiveModel, Entity, Model};
use loco_rs::prelude::*;
use sea_orm::{
    ActiveValue::Set, ColumnTrait, ConnectionTrait, DatabaseBackend, DatabaseTransaction,
    EntityTrait, QueryFilter, QueryOrder, QuerySelect, Statement, TransactionTrait,
};
use serde::Deserialize;
use serde_json::json;

use super::{
    _entities::{added_records, import_columns, imports, tables, users},
    access::{Access, Right},
    records::{self, RowWrite, SaveNote, SaveResult},
    table_rules::{self, Checked, Matching, Mode, Outcome, RuleRow},
    spreadsheet_import::{links::LinkIndex, plan::ColumnPlan, run::LOCK_TABLE},
    table_design::{self, ColumnInfo, TableDef},
};
use crate::{
    dtos::{
        rows_to_fix::{
            CellEdit, CellView, FixOffer, GroupFixRequest, ImportFilter, RowToFixView,
            RowsToFixView,
        },
        tables::ColumnHeader,
    },
    spreadsheet::{
        cell_values::{
            self, numbers, reasons::Problem, ColumnType, Decimals, LinkLookup, NoLinks, Reading,
            ReadingChoices, Reason, Value,
        },
        formats::Currency,
        Cell, HeldCell,
    },
};

pub type RowsToFix = Entity;

#[async_trait::async_trait]
impl ActiveModelBehavior for ActiveModel {
    async fn before_save<C>(self, _db: &C, insert: bool) -> std::result::Result<Self, DbErr>
    where
        C: ConnectionTrait,
    {
        if !insert && self.updated_at.is_unchanged() {
            let mut this = self;
            this.updated_at = sea_orm::ActiveValue::Set(chrono::Utc::now().into());
            Ok(this)
        } else {
            Ok(self)
        }
    }
}

mod cells;

use cells::{load_cells, load_originals, reason_text, store_cells, Cells, Current, StoredProblem};

fn currents(row: &Model) -> Cells {
    load_cells(&row.current_cells)
}

fn originals(row: &Model) -> BTreeMap<u32, cells::Original> {
    load_originals(&row.original_cells)
}

fn problems_of(row: &Model) -> Vec<StoredProblem> {
    cells::load(&row.problems)
}

fn problems_json(problems: &[StoredProblem]) -> serde_json::Value {
    cells::store(&problems.to_vec())
}

fn currents_json(cells: &Cells) -> serde_json::Value {
    store_cells(cells)
}

// ---------------------------------------------------------------------------
// From an import.

/// One row the import sends here.
pub struct Waiting<'a> {
    pub row_number: u32,
    /// The file's cells as held, by file column.
    pub held: &'a [(u32, HeldCell)],
    pub problems: Vec<Problem>,
    /// "add" or "update", and the record it matched.
    pub action: &'a str,
    pub matched: Option<i64>,
}

/// Stores the rows an import sends here, in the import's transaction.
///
/// # Errors
/// On a database error.
pub async fn insert(
    txn: &DatabaseTransaction,
    table: &TableDef,
    import_id: i64,
    file_columns: &[ColumnPlan],
    rows: Vec<Waiting<'_>>,
) -> std::result::Result<(), DbErr> {
    if rows.is_empty() {
        return Ok(());
    }
    // Each kept file column knows its table column.
    let by_column: HashMap<i64, u32> = file_columns
        .iter()
        .filter(|c| !c.skipped)
        .filter_map(|c| c.column_id.map(|id| (id, c.position)))
        .collect();
    let by_name: HashMap<&str, i64> = table
        .columns
        .iter()
        .map(|c| (c.name.as_str(), c.id))
        .collect();
    let models: Vec<ActiveModel> = rows
        .into_iter()
        .map(|w| {
            let held: HashMap<u32, &HeldCell> = w.held.iter().map(|(c, h)| (*c, h)).collect();
            let current: Cells = table
                .columns
                .iter()
                .map(|column| {
                    let cell = by_column
                        .get(&column.id)
                        .and_then(|position| held.get(position))
                        .map(|h| (*h).clone());
                    (column.id, Current { held: cell, typed: None })
                })
                .collect();
            let originals: BTreeMap<String, cells::Original> = file_columns
                .iter()
                .map(|plan| {
                    (
                        plan.position.to_string(),
                        cells::Original {
                            header: plan.header.clone(),
                            held: held.get(&plan.position).map(|h| (*h).clone()),
                        },
                    )
                })
                .collect();
            let problems: Vec<StoredProblem> = w
                .problems
                .into_iter()
                .map(|p| StoredProblem {
                    column_id: by_name.get(p.column.as_str()).copied().unwrap_or_default(),
                    problem: p,
                })
                .collect();
            ActiveModel {
                table_id: Set(table.table.id),
                import_id: Set(import_id),
                row_number: Set(i64::from(w.row_number)),
                original_cells: Set(cells::store(&originals)),
                current_cells: Set(currents_json(&current)),
                action: Set(w.action.to_string()),
                matched_record_id: Set(w.matched),
                problems: Set(problems_json(&problems)),
                status: Set("open".into()),
                version: Set(1),
                fits_now: Set(false),
                ..Default::default()
            }
        })
        .collect();
    for chunk in models.chunks(1_000) {
        Entity::insert_many(chunk.to_vec()).exec(txn).await?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Reading and checking a waiting row.

/// How each column of a table reads typed text: the choices its import made,
/// else the person's own.
async fn readings(
    db: &impl ConnectionTrait,
    table: &TableDef,
    import_id: i64,
    mine: &ReadingChoices,
) -> std::result::Result<HashMap<i64, ReadingChoices>, DbErr> {
    let stored = import_columns::Entity::find()
        .filter(import_columns::Column::ImportId.eq(import_id))
        .all(db)
        .await?;
    let plans = import_columns::Model::plans(&stored);
    let mut out = HashMap::new();
    for (row, plan) in stored.iter().zip(plans) {
        if let Some(column_id) = row.column_id {
            out.insert(column_id, plan.reading);
        }
    }
    for c in &table.columns {
        out.entry(c.id).or_insert_with(|| mine.clone());
    }
    Ok(out)
}

/// Link indexes for a table's link columns, for the given rows' texts.
async fn link_indexes(
    db: &impl ConnectionTrait,
    table: &TableDef,
    rows: &[&Cells],
) -> std::result::Result<HashMap<i64, LinkIndex>, DbErr> {
    let mut out = HashMap::new();
    for column in table
        .columns
        .iter()
        .filter(|c| c.spec.kind == ColumnType::Link)
    {
        let Some(target) = column.spec.link_to else {
            continue;
        };
        let Ok(target) = TableDef::load(db, target).await else {
            continue;
        };
        let texts: Vec<String> = rows
            .iter()
            .filter_map(|r| r.get(&column.id).map(Current::text))
            .collect();
        out.insert(
            column.id,
            LinkIndex::load(db, &target, texts.iter().map(String::as_str)).await?,
        );
    }
    Ok(out)
}

/// Reads every cell with the one reader (held cells exactly as the import
/// read them, typed text as typed) and checks the table's rules with the one
/// checker: the values, and the problems (value problems first).
async fn evaluate(
    db: &impl ConnectionTrait,
    table: &TableDef,
    how: &RowAction,
    cells: &Cells,
    readings: &HashMap<i64, ReadingChoices>,
    links: &HashMap<i64, LinkIndex>,
) -> std::result::Result<RowCheck, DbErr> {
    let mut values = Vec::with_capacity(table.columns.len());
    let mut checked = Vec::with_capacity(table.columns.len());
    let mut written = Vec::with_capacity(table.columns.len());
    let mut problems = Vec::new();
    for column in &table.columns {
        let current = cells.get(&column.id).cloned().unwrap_or_default();
        let cell = current.cell();
        written.push(cell.as_ref().map(Cell::written));
        let how = readings.get(&column.id).cloned().unwrap_or_default();
        let lookup: &dyn LinkLookup = match links.get(&column.id) {
            Some(ix) => ix,
            None => &NoLinks,
        };
        match cell_values::read(cell.as_ref(), &column.spec, &how, lookup) {
            Reading::Fits { value, .. } => {
                values.push(Some(value.clone()));
                checked.push(Checked::Value(value));
            }
            Reading::Blank => {
                values.push(None);
                checked.push(Checked::Blank);
            }
            Reading::DoesNotFit(reason) => {
                problems.push(StoredProblem {
                    column_id: column.id,
                    problem: Problem {
                        column: column.name.clone(),
                        value: Some(current.text()),
                        reason,
                    },
                });
                values.push(None);
                checked.push(Checked::Misfit);
            }
        }
    }
    let rule_row = RuleRow {
        number: 0,
        cells: &checked,
        written: &written,
    };
    let existing = records::existing(db, table, &[checked.as_slice()]).await?;
    let columns = records::rule_columns(table);
    let m = how
        .match_column
        .filter(|_| how.action == "update")
        .and_then(|id| table.columns.iter().position(|c| c.id == id));
    let decided = match m {
        Some(m) => {
            let wanted: Vec<&Value> = checked.get(m).and_then(Checked::value).into_iter().collect();
            let found = records::records_by(db, table, m, &wanted).await?;
            let matching = Matching {
                mode: Mode::Update,
                column: m,
                table: table.table.name.clone(),
                records: &found,
            };
            table_rules::decide(&columns, std::slice::from_ref(&rule_row), &existing, Some(&matching))
        }
        None => table_rules::decide(&columns, std::slice::from_ref(&rule_row), &existing, None),
    }
    .pop()
    .expect("one row decided");
    for p in decided.problems {
        let column_id = table
            .columns
            .iter()
            .find(|c| c.name == p.column)
            .map_or(0, |c| c.id);
        problems.push(StoredProblem { column_id, problem: p });
    }
    for kept in &how.repeated {
        if !problems.iter().any(|p| p.column_id == kept.column_id && p.problem.reason.is_table_rule()) {
            problems.push(kept.clone());
        }
    }
    Ok((values, problems, decided.outcome))
}

/// What a waiting row will do: its action, and the column its import
/// matched rows on.
struct RowAction {
    action: String,
    match_column: Option<i64>,
    /// V15: an update row repeating a key earlier in its file keeps "is
    /// also in row <n>" while that cell holds the file's value; it can only
    /// be changed or discarded.
    repeated: Vec<StoredProblem>,
}

impl RowAction {
    fn of(row: &Model, match_column: Option<i64>) -> Self {
        let current = currents(row);
        let repeated = if row.action == "update" {
            problems_of(row)
                .into_iter()
                .filter(|p| matches!(p.problem.reason, Reason::AlsoInRow { .. }))
                .filter(|p| current.get(&p.column_id).is_none_or(|c| c.typed.is_none()))
                .collect()
        } else {
            Vec::new()
        };
        Self {
            action: row.action.clone(),
            match_column,
            repeated,
        }
    }
}

async fn row_action(db: &impl ConnectionTrait, row: &Model) -> std::result::Result<RowAction, DbErr> {
    let match_column = imports::Entity::find_by_id(row.import_id)
        .one(db)
        .await?
        .and_then(|i| i.match_column_id);
    Ok(RowAction::of(row, match_column))
}

// ---------------------------------------------------------------------------
// Errors a fixer sees.

fn conflict(msg: impl Into<String>) -> Error {
    Error::CustomError(
        axum::http::StatusCode::CONFLICT,
        loco_rs::controller::ErrorDetail::new("conflict", msg.into()),
    )
}

fn forbidden() -> Error {
    Error::CustomError(
        axum::http::StatusCode::FORBIDDEN,
        loco_rs::controller::ErrorDetail::new("forbidden", "You don't have the right to do that."),
    )
}

fn import_running(table: &tables::Model) -> Error {
    conflict(format!(
        "An import into {} is running; try again in a moment.",
        table.name
    ))
}

/// Starts a fixer's transaction: a bounded lock wait (V10: a few seconds),
/// then the table's lock shared, which waits while an import holds it.
async fn begin_fix(db: &DatabaseConnection, table: &tables::Model) -> Result<DatabaseTransaction> {
    let txn = db.begin().await?;
    txn.execute_unprepared(
        "SET LOCAL lock_timeout = '3s'; SET LOCAL idle_in_transaction_session_timeout = '30s'",
    )
    .await?;
    let locked = txn
        .execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "SELECT pg_advisory_xact_lock_shared($1, $2)",
            [
                LOCK_TABLE.into(),
                i32::try_from(table.id).unwrap_or(i32::MAX).into(),
            ],
        ))
        .await;
    match locked {
        Ok(_) => Ok(txn),
        Err(e) if is_lock_timeout(&e) => Err(import_running(table)),
        Err(e) => Err(e.into()),
    }
}

fn is_lock_timeout(e: &DbErr) -> bool {
    let text = e.to_string();
    text.contains("55P03")
        || text.contains("lock timeout")
        || text.contains("canceling statement due to lock timeout")
}

fn map_lock_error(table: &tables::Model, e: DbErr) -> Error {
    let text = e.to_string();
    if text.contains("40P01") || text.contains("40001") || text.contains("deadlock detected") || text.contains("could not serialize") {
        return conflict("Someone else saved this row at the same moment. Your change wasn't saved; try again.");
    }
    if is_lock_timeout(&e) {
        import_running(table)
    } else {
        e.into()
    }
}

// ---------------------------------------------------------------------------
// Views.

fn can_save(access: &Access, table_id: i64, row: &Model) -> bool {
    match row.action.as_str() {
        "update" => access.can(table_id, Right::Edit),
        _ => access.can(table_id, Right::Add),
    }
}

/// A table in the trash keeps its waiting rows, but they can't be worked on
/// until it is restored.
fn refuse_if_trashed(table: &tables::Model) -> Result<()> {
    if table.deleted_at.is_some() {
        return Err(conflict(format!("{} is in the trash; restore it to fix its rows.", table.name)));
    }
    Ok(())
}

fn can_fix(access: &Access, table_id: i64) -> bool {
    access.can(table_id, Right::Add) || access.can(table_id, Right::Edit)
}

fn view(row: &Model, table: &TableDef, file_name: &str, access: &Access) -> RowToFixView {
    let current = currents(row);
    let problems = problems_of(row);
    let cells = table
        .columns
        .iter()
        .map(|c| {
            let cell = current.get(&c.id);
            let text = cell.map(Current::text).unwrap_or_default();
            let original = cell.and_then(Current::original).filter(|o| *o != text);
            CellView {
                column_id: c.id,
                problem: problems
                    .iter()
                    .find(|p| p.column_id == c.id)
                    .map(|p| p.problem.reason.to_string()),
                text,
                original,
            }
        })
        .collect();
    RowToFixView {
        id: row.id,
        row_number: u32::try_from(row.row_number).unwrap_or(0),
        import_id: row.import_id,
        file_name: file_name.to_string(),
        action: row.action.clone(),
        status: row.status.clone(),
        version: row.version,
        cells,
        reason: reason_text(&problems),
        fits_now: row.fits_now,
        can_fix: can_fix(access, table.table.id) && table.table.deleted_at.is_none(),
        can_save: can_save(access, table.table.id, row) && table.table.deleted_at.is_none(),
        discarded_reason: row.discarded_reason.clone(),
        assigned_to: None,
        comments: Vec::new(),
    }
}

/// Fills in whom each row is assigned to and its comments.
async fn decorate(db: &DatabaseConnection, views: &mut [RowToFixView], rows: &[Model], viewer: chrono_tz::Tz) -> Result<()> {
    use super::_entities::row_comments;
    let ids: Vec<i64> = rows.iter().map(|r| r.id).collect();
    let comments = row_comments::Entity::find()
        .filter(row_comments::Column::RowsToFixId.is_in(ids))
        .order_by_asc(row_comments::Column::Id)
        .all(db)
        .await?;
    let mut people: Vec<i64> = rows.iter().filter_map(|r| r.assigned_to).collect();
    people.extend(comments.iter().map(|c| c.user_id));
    people.sort_unstable();
    people.dedup();
    let names: HashMap<i64, String> = users::Entity::find()
        .filter(super::_entities::users::Column::Id.is_in(people))
        .all(db)
        .await?
        .into_iter()
        .map(|u| (u.id, u.name))
        .collect();
    for (view, row) in views.iter_mut().zip(rows) {
        view.assigned_to = row.assigned_to.map(|id| crate::dtos::imports::NamedRef {
            id,
            name: names.get(&id).cloned().unwrap_or_default(),
        });
        view.comments = comments
            .iter()
            .filter(|c| c.rows_to_fix_id == row.id)
            .map(|c| crate::dtos::rows_to_fix::CommentView {
                who: names.get(&c.user_id).cloned().unwrap_or_default(),
                when: crate::models::spreadsheet_import::run::when_text(c.created_at.with_timezone(&chrono::Utc), viewer),
                text: c.text.clone(),
            })
            .collect();
    }
    Ok(())
}

/// People who can fix rows of a table: those who may add or edit its
/// records (admins too).
///
/// # Errors
/// 404 when I can't view the table.
pub async fn assignees(db: &DatabaseConnection, access: &Access, table_id: i64) -> Result<Vec<crate::dtos::imports::NamedRef>> {
    let table = TableDef::load(db, table_id).await.map_err(|_| Error::NotFound)?;
    access.require(&table.table, Right::View)?;
    let mut out = Vec::new();
    for user in users::Entity::find()
        .order_by_asc(super::_entities::users::Column::Name)
        .all(db)
        .await?
    {
        let theirs = Access::load(db, &user).await?;
        if can_fix(&theirs, table_id) {
            out.push(crate::dtos::imports::NamedRef { id: user.id, name: user.name });
        }
    }
    Ok(out)
}

/// Assigns waiting rows to someone who holds every right they need.
///
/// # Errors
/// 403 when I can't fix rows of the table; 400 when they can't.
pub async fn assign(db: &DatabaseConnection, access: &Access, table_id: i64, row_ids: &[i64], user_id: i64) -> Result<u32> {
    let table = TableDef::load(db, table_id).await.map_err(|_| Error::NotFound)?;
    access.require(&table.table, Right::View)?;
    if !can_fix(access, table_id) {
        return Err(forbidden());
    }
    refuse_if_trashed(&table.table)?;
    let person = users::Entity::find_by_id(user_id).one(db).await?.ok_or(Error::NotFound)?;
    let theirs = Access::load(db, &person).await?;
    let rows = Entity::find()
        .filter(super::_entities::rows_to_fix::Column::TableId.eq(table_id))
        .filter(super::_entities::rows_to_fix::Column::Id.is_in(row_ids.to_vec()))
        .filter(super::_entities::rows_to_fix::Column::Status.eq("open"))
        .all(db)
        .await?;
    if !can_fix(&theirs, table_id) || rows.iter().any(|r| !can_save(&theirs, table_id, r)) {
        return Err(Error::BadRequest(format!("{} can't fix these rows.", person.name)));
    }
    for row in &rows {
        let mut active: ActiveModel = row.clone().into();
        active.assigned_to = Set(Some(user_id));
        active.update(db).await?;
    }
    Ok(u32::try_from(rows.len()).unwrap_or(u32::MAX))
}

/// A comment on a waiting row, by anyone who can view the table.
///
/// # Errors
/// 404 when I can't view the table; 400 for an empty comment.
pub async fn comment(db: &DatabaseConnection, access: &Access, user: &users::Model, row_id: i64, text: &str) -> Result<()> {
    let (_, table) = load_row(db, row_id).await?;
    access.require(&table.table, Right::View)?;
    let text = text.trim();
    if text.is_empty() {
        return Err(Error::BadRequest("Write a comment first.".into()));
    }
    super::_entities::row_comments::ActiveModel {
        rows_to_fix_id: Set(row_id),
        user_id: Set(user.id),
        text: Set(text.to_string()),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(())
}

async fn file_names(db: &DatabaseConnection, rows: &[Model]) -> Result<HashMap<i64, String>> {
    let ids: Vec<i64> = rows.iter().map(|r| r.import_id).collect();
    file_names_of(db, ids).await
}

async fn file_names_of(db: &DatabaseConnection, mut ids: Vec<i64>) -> Result<HashMap<i64, String>> {
    ids.sort_unstable();
    ids.dedup();
    Ok(imports::Entity::find()
        .filter(imports::Column::Id.is_in(ids))
        .all(db)
        .await?
        .into_iter()
        .map(|i| (i.id, i.file_name))
        .collect())
}

/// A waiting row's id, import and problems, without its cells.
struct LightRow {
    id: i64,
    import_id: i64,
    problems: Vec<StoredProblem>,
}

/// The rows a filter asks for, in list order, light.
async fn light_rows(db: &DatabaseConnection, table_id: i64, filter: &Filter) -> Result<Vec<LightRow>> {
    use super::_entities::rows_to_fix::Column as C;
    let mut q = Entity::find()
        .select_only()
        .column(C::Id)
        .column(C::ImportId)
        .column(C::Problems)
        .filter(C::TableId.eq(table_id))
        .filter(C::Status.eq(filter.status.clone().unwrap_or_else(|| "open".into())));
    if let Some(import) = filter.import {
        q = q.filter(C::ImportId.eq(import));
    }
    if let Some(person) = filter.assigned.as_deref().and_then(|a| a.parse::<i64>().ok()) {
        q = q.filter(C::AssignedTo.eq(person));
    }
    let rows: Vec<(i64, i64, serde_json::Value)> = q
        .order_by_asc(C::ImportId)
        .order_by_asc(C::RowNumber)
        .into_tuple()
        .all(db)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(id, import_id, problems)| LightRow { id, import_id, problems: cells::load(&problems) })
        .filter(|r| {
            filter
                .problem
                .as_ref()
                .is_none_or(|p| r.problems.iter().any(|s| s.problem.reason.group_text() == *p))
        })
        .collect())
}

/// What a filter asks for.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Filter {
    pub status: Option<String>,
    pub import: Option<i64>,
    pub problem: Option<String>,
    /// "me", or a person's id.
    pub assigned: Option<String>,
    /// The browser's time zone, for times when my profile has none.
    pub tz: Option<String>,
    /// The list's page (from 1) and its size (100 when not given).
    pub page: Option<u32>,
    pub page_size: Option<u32>,
}

async fn filtered(db: &DatabaseConnection, table_id: i64, filter: &Filter) -> Result<Vec<Model>> {
    let mut q = Entity::find()
        .filter(super::_entities::rows_to_fix::Column::TableId.eq(table_id))
        .filter(
            super::_entities::rows_to_fix::Column::Status
                .eq(filter.status.clone().unwrap_or_else(|| "open".into())),
        );
    if let Some(import) = filter.import {
        q = q.filter(super::_entities::rows_to_fix::Column::ImportId.eq(import));
    }
    if let Some(person) = filter.assigned.as_deref().and_then(|a| a.parse::<i64>().ok()) {
        q = q.filter(super::_entities::rows_to_fix::Column::AssignedTo.eq(person));
    }
    let rows = q
        .order_by_asc(super::_entities::rows_to_fix::Column::ImportId)
        .order_by_asc(super::_entities::rows_to_fix::Column::RowNumber)
        .all(db)
        .await?;
    Ok(match &filter.problem {
        Some(p) => rows
            .into_iter()
            .filter(|r| {
                problems_of(r)
                    .iter()
                    .any(|s| s.problem.reason.group_text() == *p)
            })
            .collect(),
        None => rows,
    })
}

/// Open rows waiting in a table.
///
/// # Errors
/// On a database error.
pub async fn open_count(db: &DatabaseConnection, table_id: i64) -> Result<u32> {
    let n = Entity::find()
        .filter(super::_entities::rows_to_fix::Column::TableId.eq(table_id))
        .filter(super::_entities::rows_to_fix::Column::Status.eq("open"))
        .count(db)
        .await?;
    Ok(u32::try_from(n).unwrap_or(u32::MAX))
}

fn fix_offers(table: &TableDef, rows: &[Vec<StoredProblem>], access: &Access) -> Vec<FixOffer> {
    let changes_columns = access.can(table.table.id, Right::ChangeColumns);
    let mut round: BTreeMap<i64, u32> = BTreeMap::new();
    let mut options: BTreeMap<(i64, String), u32> = BTreeMap::new();
    let mut blanks: BTreeMap<i64, u32> = BTreeMap::new();
    let mut long: BTreeMap<i64, u32> = BTreeMap::new();
    for row in rows {
        for p in row.iter().cloned() {
            match p.problem.reason {
                Reason::HasDecimals | Reason::TooManyDecimals { .. } => {
                    *round.entry(p.column_id).or_default() += 1;
                }
                Reason::NotOption => {
                    for part in p.problem.value.unwrap_or_default().split(',') {
                        *options
                            .entry((p.column_id, part.trim().to_string()))
                            .or_default() += 1;
                    }
                }
                Reason::Blank => *blanks.entry(p.column_id).or_default() += 1,
                Reason::TooLong => *long.entry(p.column_id).or_default() += 1,
                _ => {}
            }
        }
    }
    let name = |id: i64| {
        table
            .columns
            .iter()
            .find(|c| c.id == id)
            .map_or("", |c| c.name.as_str())
            .to_string()
    };
    let mut out = Vec::new();
    // Several columns to round: each offer says which.
    let several = round.len() > 1;
    for (column_id, count) in round {
        out.push(FixOffer {
            kind: "round".into(),
            column_id,
            label: if several {
                format!("Round all {count} in {}", name(column_id))
            } else {
                format!("Round all {count}")
            },
            value: None,
            count,
        });
    }
    if changes_columns {
        for ((column_id, value), count) in options {
            out.push(FixOffer {
                kind: "add_option".into(),
                column_id,
                label: format!("Add {value} as an option"),
                value: Some(value),
                count,
            });
        }
    }
    for (column_id, count) in blanks {
        out.push(FixOffer {
            kind: "fill".into(),
            column_id,
            label: "Fill all with…".into(),
            value: None,
            count,
        });
    }
    if changes_columns {
        for (column_id, count) in long {
            out.push(FixOffer {
                kind: "long_text".into(),
                column_id,
                label: format!("Make {} Long text", name(column_id)),
                value: None,
                count,
            });
        }
    }
    out
}

/// The list for a table, as filtered.
///
/// # Errors
/// 404 when I can't view the table.
pub async fn list(
    db: &DatabaseConnection,
    access: &Access,
    table_id: i64,
    filter: &Filter,
    viewer: chrono_tz::Tz,
) -> Result<RowsToFixView> {
    let table = TableDef::load(db, table_id)
        .await
        .map_err(|_| Error::NotFound)?;
    access.require(&table.table, Right::View)?;
    let mut filter = filter.clone();
    if filter.assigned.as_deref() == Some("me") {
        filter.assigned = Some(access.user_id.to_string());
    }
    let filter = &filter;
    // Every matching row's id and problems (light), then one page in full.
    let all_open = light_rows(db, table_id, &Filter::default()).await?;
    let unfiltered = filter.status.as_deref().is_none_or(|s| s == "open")
        && filter.import.is_none()
        && filter.problem.is_none()
        && filter.assigned.is_none();
    let filtered_rows;
    let matching: &[LightRow] = if unfiltered {
        &all_open
    } else {
        filtered_rows = light_rows(db, table_id, filter).await?;
        &filtered_rows
    };
    let page_size = filter.page_size.unwrap_or(100).clamp(1, 1_000);
    let page = filter.page.unwrap_or(1).max(1);
    let total = u32::try_from(matching.len()).unwrap_or(u32::MAX);
    let page_ids: Vec<i64> = matching
        .iter()
        .skip(usize::try_from((page - 1) * page_size).unwrap_or(usize::MAX))
        .take(usize::try_from(page_size).unwrap_or(100))
        .map(|r| r.id)
        .collect();
    let mut rows = Entity::find()
        .filter(super::_entities::rows_to_fix::Column::Id.is_in(page_ids.clone()))
        .all(db)
        .await?;
    rows.sort_by_key(|r| page_ids.iter().position(|id| *id == r.id));
    let names = file_names(db, &rows).await?;
    let all_names = file_names_of(db, all_open.iter().map(|r| r.import_id).collect()).await?;
    let mut problems: Vec<String> = all_open
        .iter()
        .flat_map(|r| r.problems.iter())
        .map(|p| p.problem.reason.group_text())
        .collect();
    problems.sort();
    problems.dedup();
    let mut imports: Vec<ImportFilter> = all_names
        .into_iter()
        .map(|(id, file_name)| ImportFilter { id, file_name })
        .collect();
    imports.sort_by_key(|i| i.id);
    let open_problems: Vec<Vec<StoredProblem>> = all_open.into_iter().map(|r| r.problems).collect();
    let mut views: Vec<RowToFixView> = rows
        .iter()
        .map(|r| view(r, &table, names.get(&r.import_id).map_or("", String::as_str), access))
        .collect();
    decorate(db, &mut views, &rows, viewer).await?;
    Ok(RowsToFixView {
        open_count: u32::try_from(open_problems.len()).unwrap_or(u32::MAX),
        total,
        page,
        page_size,
        columns: headers(&table),
        rows: views,
        fixes: if can_fix(access, table_id) && table.table.deleted_at.is_none() {
            fix_offers(&table, &open_problems, access)
        } else {
            Vec::new()
        },
        imports,
        problems,
        can_fix: can_fix(access, table_id) && table.table.deleted_at.is_none(),
    })
}

fn headers(table: &TableDef) -> Vec<ColumnHeader> {
    table
        .columns
        .iter()
        .map(|c| ColumnHeader {
            id: c.id,
            name: c.name.clone(),
            col_type: c.spec.kind.label().to_string(),
            required: c.required,
            unique: c.unique,
            key: c.key,
            display: table.table.display_column_id == Some(c.id),
        })
        .collect()
}

// ---------------------------------------------------------------------------
// Fixing.

/// Saves a row that fits as the action it remembers; returns whether it saved.
/// Who is fixing, and the reading they bring for columns no import filled.
pub struct Fixer<'a> {
    pub access: &'a Access,
    pub actor: i64,
    pub mine: &'a ReadingChoices,
}

/// A checked row: its values and its problems.
type RowCheck = (Vec<Option<Value>>, Vec<StoredProblem>, Outcome);

async fn save_if_fits(
    txn: &DatabaseTransaction,
    table: &TableDef,
    row: &Model,
    cells: &Cells,
    (values, problems, outcome): RowCheck,
    fixer: &Fixer<'_>,
    note: Option<String>,
) -> std::result::Result<Model, DbErr> {
    let actor = fixer.actor;
    let allowed = can_save(fixer.access, table.table.id, row);
    let mut active: ActiveModel = row.clone().into();
    // The version moves when what the row holds or does changes: new cells,
    // or the row joining the table. A check that changes neither (a Save of
    // a row that still doesn't fit) leaves an open editor's version valid.
    let changed_cells = currents_json(cells) != row.current_cells;
    active.current_cells = Set(currents_json(cells));
    if changed_cells {
        active.updated_by = Set(Some(actor));
        active.version = Set(row.version + 1);
    }
    if !problems.is_empty() {
        active.problems = Set(problems_json(&problems));
        active.fits_now = Set(false);
        return active.update(txn).await;
    }
    if !allowed {
        // It fits, but saving needs a right I don't have: it stays open.
        active.problems = Set(json!([]));
        active.fits_now = Set(true);
        return active.update(txn).await;
    }
    let note = SaveNote {
        actor,
        note: Some(note.unwrap_or_else(|| "fixed in Rows to fix".into())),
    };
    let write = match &outcome {
        Outcome::Add => RowWrite::Add(values),
        Outcome::Update { id, version, changes } => RowWrite::Update {
            id: *id,
            version: Some(*version),
            changes: changes.iter().map(|c| (*c, values[*c].clone())).collect(),
        },
        // Nothing to change: the record already holds these values (V7).
        // The row is done as "updated" (V16: four statuses), but names no
        // changed record, so undo doesn't count it among the updates.
        Outcome::Unchanged { id } => {
            active.version = Set(row.version + 1);
            active.updated_by = Set(Some(actor));
            active.status = Set("updated".into());
            active.matched_record_id = Set(Some(*id));
            active.record_id = Set(None);
            active.problems = Set(json!([]));
            active.fits_now = Set(false);
            return active.update(txn).await;
        }
    };
    match records::save(txn, table, &[write], &note).await?.pop() {
        Some(SaveResult::Saved { id }) if matches!(outcome, Outcome::Update { .. }) => {
            active.version = Set(row.version + 1);
            active.updated_by = Set(Some(actor));
            active.status = Set("updated".into());
            active.record_id = Set(Some(id));
            active.problems = Set(json!([]));
            active.fits_now = Set(false);
        }
        Some(SaveResult::Saved { id }) => {
            added_records::ActiveModel {
                import_id: Set(row.import_id),
                record_id: Set(id),
                ..Default::default()
            }
            .insert(txn)
            .await?;
            active.version = Set(row.version + 1);
            active.updated_by = Set(Some(actor));
            active.status = Set("added".into());
            active.record_id = Set(Some(id));
            active.problems = Set(json!([]));
            active.fits_now = Set(false);
        }
        Some(SaveResult::Refused(p)) => {
            let stored: Vec<StoredProblem> = p
                .into_iter()
                .map(|p| StoredProblem {
                    column_id: table
                        .columns
                        .iter()
                        .find(|c| c.name == p.column)
                        .map_or(0, |c| c.id),
                    problem: p,
                })
                .collect();
            active.problems = Set(problems_json(&stored));
        }
        None => {}
    }
    active.update(txn).await
}

async fn load_row(db: &DatabaseConnection, id: i64) -> Result<(Model, TableDef)> {
    let row = Entity::find_by_id(id)
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    let table = TableDef::load(db, row.table_id)
        .await
        .map_err(|_| Error::NotFound)?;
    Ok((row, table))
}

/// A waiting row's cells with my typed edits.
fn edited_cells(table: &TableDef, row: &Model, edits: &[CellEdit]) -> Cells {
    let mut cells = currents(row);
    for e in edits {
        if table.columns.iter().any(|c| c.id == e.column_id) {
            let typed = cells.get(&e.column_id).cloned().unwrap_or_default().typed_as(e.text.clone());
            cells.insert(e.column_id, typed);
        }
    }
    cells
}

/// "Asha changed this row while you were editing it. Your change wasn't
/// saved.", with the row as it is now.
async fn changed_meanwhile(db: &impl ConnectionTrait, table: &TableDef, access: &Access, now: &Model) -> Result<Error> {
    let who = match now.updated_by {
        Some(u) => users::Entity::find_by_id(u)
            .one(db)
            .await?
            .map_or_else(|| "Someone".into(), |u| u.name),
        None => "Someone".into(),
    };
    Ok(Error::CustomError(
        axum::http::StatusCode::CONFLICT,
        loco_rs::controller::ErrorDetail {
            error: Some("conflict".into()),
            description: Some(format!(
                "{who} changed this row while you were editing it. Your change wasn't saved."
            )),
            errors: Some(json!(view(now, table, "", access))),
        },
    ))
}

/// Locks a waiting row FOR UPDATE, refusing one that is no longer open or
/// (when a version is given) was changed since I opened it.
async fn lock_open_row(
    txn: &DatabaseTransaction,
    table: &TableDef,
    access: &Access,
    id: i64,
    version: Option<i64>,
) -> Result<Model> {
    let locked = Entity::find_by_id(id)
        .lock_exclusive()
        .one(txn)
        .await
        .map_err(|e| map_lock_error(&table.table, e))?
        .ok_or(Error::NotFound)?;
    if version.is_some_and(|v| v != locked.version) {
        return Err(changed_meanwhile(txn, table, access, &locked).await?);
    }
    if locked.status != "open" {
        return Err(conflict("This row is no longer waiting."));
    }
    Ok(locked)
}

/// Keeps an edit without saving (an import holds the table), in its own
/// short transaction that locks only the row.
async fn keep_edit_only(
    db: &DatabaseConnection,
    table: &TableDef,
    access: &Access,
    user: &users::Model,
    id: i64,
    version: i64,
    edits: &[CellEdit],
) -> Result<Option<Model>> {
    let txn = db.begin().await?;
    txn.execute_unprepared("SET LOCAL lock_timeout = '3s'").await?;
    let locked = lock_open_row(&txn, table, access, id, Some(version)).await?;
    let cells = edited_cells(table, &locked, edits);
    let mut active: ActiveModel = locked.clone().into();
    active.current_cells = Set(currents_json(&cells));
    active.version = Set(locked.version + 1);
    active.updated_by = Set(Some(user.id));
    let kept = active.update(&txn).await?;
    txn.commit().await?;
    Ok(Some(kept))
}

/// Edits cells of a waiting row; when it then fits and I may save it, it is
/// saved as the action it remembers. The edit is kept even when the save has
/// to wait for a running import.
///
/// # Errors
/// 409 when someone else saved the row first, or an import holds the table.
pub async fn edit(
    db: &DatabaseConnection,
    access: &Access,
    user: &users::Model,
    mine: &ReadingChoices,
    id: i64,
    version: i64,
    edits: &[CellEdit],
) -> Result<RowToFixView> {
    let (row, table) = load_row(db, id).await?;
    access.require(&table.table, Right::View)?;
    if !can_fix(access, table.table.id) {
        return Err(forbidden());
    }
    refuse_if_trashed(&table.table)?;
    if row.status != "open" {
        return Err(conflict("This row is no longer waiting."));
    }
    let fixer = Fixer {
        access,
        actor: user.id,
        mine,
    };
    // The edit, its re-check and its save in one transaction, in the lock
    // order: the table (shared, waiting up to 3 s for a running import), the
    // import, then the waiting row FOR UPDATE with its version checked. A
    // Save racing the edit waits for the row and then finds it saved.
    let txn = match begin_fix(db, &table.table).await {
        Ok(txn) => txn,
        Err(e) => {
            // An import holds the table: the edit is kept on its own (V10)
            // and shows its own problems; it is saved when fixed again or
            // re-checked after the import.
            if let Some(kept) = keep_edit_only(db, &table, access, user, id, version, edits).await? {
                let cells = currents(&kept);
                recheck_kept(db, &table, &kept, &cells, mine).await?;
            }
            return Err(e);
        }
    };
    refuse_if_undone(&txn, row.import_id).await?;
    let locked = lock_open_row(&txn, &table, access, id, Some(version)).await?;
    let cells = edited_cells(&table, &locked, edits);
    let mut active: ActiveModel = locked.clone().into();
    active.current_cells = Set(currents_json(&cells));
    active.version = Set(locked.version + 1);
    active.updated_by = Set(Some(user.id));
    let kept = active.update(&txn).await.map_err(|e| map_lock_error(&table.table, e))?;
    let result = check_and_save(&txn, &table, &kept, &cells, &fixer, None).await;
    let saved = result.map_err(|e| map_lock_error(&table.table, e))?;
    txn.commit().await.map_err(|e| map_lock_error(&table.table, e))?;
    if let (true, Some(record)) = (matches!(saved.status.as_str(), "added" | "updated"), saved.record_id) {
        recheck_saved(db, table.table.id, &[record]).await?;
    }
    let names = file_names(db, std::slice::from_ref(&saved)).await?;
    Ok(view(
        &saved,
        &table,
        names.get(&saved.import_id).map_or("", String::as_str),
        access,
    ))
}

/// Takes the waiting row's import FOR SHARE before the row (lock order
/// 6.1, review item 18), refusing once the import has been undone.
async fn refuse_if_undone(txn: &DatabaseTransaction, import_id: i64) -> Result<()> {
    if import_undone(txn, import_id).await? {
        return Err(conflict("This import has been undone."));
    }
    Ok(())
}

async fn import_undone(txn: &DatabaseTransaction, import_id: i64) -> std::result::Result<bool, DbErr> {
    let row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "SELECT status FROM imports WHERE id = $1 FOR SHARE",
            [import_id.into()],
        ))
        .await?;
    Ok(row.and_then(|r| r.try_get_by_index::<String>(0).ok()).as_deref() == Some("undone"))
}

/// Re-checks a kept edit without saving it.
async fn recheck_kept(
    db: &DatabaseConnection,
    table: &TableDef,
    row: &Model,
    cells: &Cells,
    mine: &ReadingChoices,
) -> std::result::Result<(), DbErr> {
    let txn = db.begin().await?;
    let readings = readings(&txn, table, row.import_id, mine).await?;
    let links = link_indexes(&txn, table, &[cells]).await?;
    let how = row_action(&txn, row).await?;
    let (_, problems, _) = evaluate(&txn, table, &how, cells, &readings, &links).await?;
    let mut active: ActiveModel = row.clone().into();
    active.fits_now = Set(problems.is_empty());
    active.problems = Set(problems_json(&problems));
    active.update(&txn).await?;
    txn.commit().await
}

async fn check_and_save(
    txn: &DatabaseTransaction,
    table: &TableDef,
    row: &Model,
    cells: &Cells,
    fixer: &Fixer<'_>,
    note: Option<String>,
) -> std::result::Result<Model, DbErr> {
    let readings = readings(txn, table, row.import_id, fixer.mine).await?;
    let links = link_indexes(txn, table, &[cells]).await?;
    let how = row_action(txn, row).await?;
    let checked = evaluate(txn, table, &how, cells, &readings, &links).await?;
    save_if_fits(txn, table, row, cells, checked, fixer, note).await
}

/// Saves a row that shows "Fits now".
///
/// # Errors
/// 403 without the right for its action; 409 when an import holds the table.
pub async fn save(
    db: &DatabaseConnection,
    access: &Access,
    user: &users::Model,
    mine: &ReadingChoices,
    id: i64,
) -> Result<RowToFixView> {
    let (row, table) = load_row(db, id).await?;
    access.require(&table.table, Right::View)?;
    if !can_save(access, table.table.id, &row) {
        return Err(forbidden());
    }
    refuse_if_trashed(&table.table)?;
    let txn = begin_fix(db, &table.table).await?;
    refuse_if_undone(&txn, row.import_id).await?;
    let row = lock_open_row(&txn, &table, access, id, None).await?;
    let cells = currents(&row);
    let saved = check_and_save(
        &txn,
        &table,
        &row,
        &cells,
        &Fixer {
            access,
            actor: user.id,
            mine,
        },
        None,
    )
    .await
    .map_err(|e| map_lock_error(&table.table, e))?;
    txn.commit().await.map_err(|e| map_lock_error(&table.table, e))?;
    if let (true, Some(record)) = (matches!(saved.status.as_str(), "added" | "updated"), saved.record_id) {
        recheck_saved(db, table.table.id, &[record]).await?;
    }
    Ok(view(&saved, &table, "", access))
}

/// Discards a waiting row with a reason; it never joins the table.
///
/// # Errors
/// 403 for someone who can't fix rows of the table.
pub async fn discard(
    db: &DatabaseConnection,
    access: &Access,
    user: &users::Model,
    id: i64,
    reason: &str,
) -> Result<RowToFixView> {
    let (row, table) = load_row(db, id).await?;
    access.require(&table.table, Right::View)?;
    if !can_fix(access, table.table.id) {
        return Err(forbidden());
    }
    refuse_if_trashed(&table.table)?;
    let reason = reason.trim();
    if reason.is_empty() {
        return Err(Error::CustomError(
            axum::http::StatusCode::BAD_REQUEST,
            loco_rs::controller::ErrorDetail::new("reason", "Give a reason to discard this row."),
        ));
    }
    let txn = db.begin().await?;
    let locked = Entity::find_by_id(row.id)
        .lock_exclusive()
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;
    if locked.status != "open" {
        return Err(conflict("This row is no longer waiting."));
    }
    let mut active: ActiveModel = locked.clone().into();
    active.status = Set("discarded".into());
    active.discarded_reason = Set(Some(reason.to_string()));
    active.version = Set(locked.version + 1);
    active.updated_by = Set(Some(user.id));
    let saved = active.update(&txn).await?;
    txn.commit().await?;
    Ok(view(&saved, &table, "", access))
}

/// Rounds a number half away from zero to the column's places.
fn rounded(text: &str, column: &ColumnInfo) -> Option<String> {
    let (value, _) = numbers::parse_text(text)?;
    let places = match column.spec.kind {
        ColumnType::Currency => match column.spec.decimals {
            Decimals::Places(p) => p,
            Decimals::General => column
                .spec
                .currency
                .unwrap_or(Currency::Rupee)
                .usual_decimals(),
        },
        _ => 0,
    };
    Some(
        value
            .with_scale_round(i64::from(places), bigdecimal::RoundingMode::HalfUp)
            .to_plain_string(),
    )
}

/// Applies a group fix to every row with its problem (or the rows given).
///
/// # Errors
/// 403 when the fix changes the table and I can't change its columns; 409
/// when an import holds the table.
pub async fn group_fix(
    db: &DatabaseConnection,
    access: &Access,
    user: &users::Model,
    mine: &ReadingChoices,
    table_id: i64,
    req: &GroupFixRequest,
) -> Result<u32> {
    let table = TableDef::load(db, table_id)
        .await
        .map_err(|_| Error::NotFound)?;
    access.require(&table.table, Right::View)?;
    if !can_fix(access, table_id) {
        return Err(forbidden());
    }
    refuse_if_trashed(&table.table)?;
    let changes_columns = matches!(req.kind.as_str(), "add_option" | "long_text");
    if changes_columns && !access.can(table_id, Right::ChangeColumns) {
        return Err(forbidden());
    }
    let column = table
        .columns
        .iter()
        .find(|c| c.id == req.column_id)
        .cloned()
        .ok_or(Error::NotFound)?;
    let txn = begin_fix(db, &table.table).await?;
    // A column change goes through table_design, the only module that
    // changes a table's design (it takes the tables row next, lock order 6.1).
    match req.kind.as_str() {
        "add_option" => {
            let value = req.value.clone().unwrap_or_default();
            table_design::add_option(&txn, table_id, column.id, &value)
                .await
                .map_err(|e| map_lock_error(&table.table, e))?;
        }
        "long_text" => table_design::make_long_text(&txn, table_id, column.id)
            .await
            .map_err(|e| map_lock_error(&table.table, e))?,
        _ => {}
    }
    let table = TableDef::load(&txn, table_id)
        .await
        .map_err(|_| Error::NotFound)?;
    let column = table
        .columns
        .iter()
        .find(|c| c.id == req.column_id)
        .cloned()
        .ok_or(Error::NotFound)?;
    let wanted = |r: &StoredProblem| {
        r.column_id == column.id
            && match req.kind.as_str() {
                "round" => matches!(
                    r.problem.reason,
                    Reason::HasDecimals | Reason::TooManyDecimals { .. }
                ),
                "add_option" => r.problem.reason == Reason::NotOption,
                "fill" => r.problem.reason == Reason::Blank,
                "long_text" => r.problem.reason == Reason::TooLong,
                _ => false,
            }
    };
    // The imports first, FOR SHARE (lock order 6.1): rows of an undone
    // import are left alone.
    let undone: std::collections::HashSet<i64> = txn
        .query_all_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "SELECT id, status FROM imports WHERE id IN (SELECT DISTINCT import_id FROM rows_to_fix WHERE table_id = $1 AND status = 'open') ORDER BY id FOR SHARE",
            [table_id.into()],
        ))
        .await
        .map_err(|e| map_lock_error(&table.table, e))?
        .iter()
        .filter(|r| r.try_get_by_index::<String>(1).ok().as_deref() == Some("undone"))
        .filter_map(|r| r.try_get_by_index::<i64>(0).ok())
        .collect();
    let rows = Entity::find()
        .filter(super::_entities::rows_to_fix::Column::TableId.eq(table_id))
        .filter(super::_entities::rows_to_fix::Column::Status.eq("open"))
        .lock_exclusive()
        .all(&txn)
        .await
        .map_err(|e| map_lock_error(&table.table, e))?;
    let mut saved = 0u32;
    let mut saved_records: Vec<i64> = Vec::new();
    for row in rows {
        if undone.contains(&row.import_id) {
            continue;
        }
        if req.rows.as_ref().is_some_and(|ids| !ids.contains(&row.id)) {
            continue;
        }
        if !problems_of(&row).iter().any(wanted) {
            continue;
        }
        let mut cells = currents(&row);
        let note = match req.kind.as_str() {
            "round" => {
                let current = cells.get(&column.id).cloned().unwrap_or_default();
                let text = current.text();
                let Some(r) = rounded(&text, &column) else {
                    continue;
                };
                cells.insert(column.id, current.typed_as(r));
                Some(format!("rounded from {text}"))
            }
            "fill" => {
                let value = req.value.clone().unwrap_or_default();
                let current = cells.get(&column.id).cloned().unwrap_or_default();
                cells.insert(column.id, current.typed_as(value));
                Some("filled in Rows to fix".into())
            }
            // The column changed: its held cell is read again with it.
            _ => None,
        };
        let after = check_and_save(
            &txn,
            &table,
            &row,
            &cells,
            &Fixer {
                access,
                actor: user.id,
                mine,
            },
            note,
        )
        .await
        .map_err(|e| map_lock_error(&table.table, e))?;
        if matches!(after.status.as_str(), "added" | "updated") {
            saved += 1;
            saved_records.extend(after.record_id);
        }
    }
    txn.commit().await?;
    recheck_saved(db, table_id, &saved_records).await?;
    Ok(saved)
}

/// Re-checks the waiting rows a save of these records can change (K14,
/// K26): in the table, open rows that fit now or have a key, unique or
/// "changed meanwhile" problem and hold one of the saved key or unique
/// values; in tables linking to it, open rows whose link didn't match and
/// names one of the saved records. Everything else can't change, so it isn't
/// read.
///
/// # Errors
/// A database error.
pub async fn recheck_saved(db: &DatabaseConnection, table_id: i64, record_ids: &[i64]) -> std::result::Result<(), DbErr> {
    use std::collections::HashSet;
    use super::_entities::rows_to_fix::Column as C;
    use crate::spreadsheet::cell_values::keys::normalise_key;
    if record_ids.is_empty() {
        return Ok(());
    }
    let Ok(table) = TableDef::load(db, table_id).await else {
        return Ok(());
    };
    let mut keys: HashMap<i64, HashSet<String>> = HashMap::new();
    let mut labels: HashSet<String> = HashSet::new();
    let shown_by = table.display_column().map(|c| c.id);
    for chunk in record_ids.chunks(5_000) {
        for record in records::find_by_ids(db, &table, chunk).await? {
            for (column, value) in table.columns.iter().zip(&record.values) {
                let Some(v) = value else { continue };
                if column.unique {
                    keys.entry(column.id).or_default().insert(super::table_rules::key_of(v));
                }
                if column.key || Some(column.id) == shown_by {
                    labels.insert(normalise_key(&cell_values::display(v, &column.spec, chrono_tz::Tz::UTC)));
                }
            }
        }
    }
    let may_change = |r: &Model| -> bool {
        let current = currents(r);
        table.columns.iter().filter(|c| c.unique).any(|c| match current.get(&c.id) {
            Some(cell) if c.spec.kind.is_textual() => keys
                .get(&c.id)
                .is_some_and(|k| k.contains(&normalise_key(&cell.text()))),
            Some(_) => true,
            None => false,
        }) || problems_of(r).iter().any(|p| p.problem.reason == Reason::ChangedMeanwhile)
    };
    let candidates = Entity::find()
        .filter(C::TableId.eq(table_id))
        .filter(C::Status.eq("open"))
        .filter(sea_orm::sea_query::Expr::cust(
            "(fits_now OR problems::text ~ '\"kind\": ?\"(AlreadyExists|AlsoInRow|KeyNoMatch|ChangedMeanwhile)\"')",
        ))
        .all(db)
        .await?;
    let mut by_import: BTreeMap<i64, Vec<i64>> = BTreeMap::new();
    for r in candidates.iter().filter(|r| may_change(r)) {
        by_import.entry(r.import_id).or_default().push(r.id);
    }
    for (import_id, ids) in by_import {
        recheck_rows(db, table_id, import_id, Some(&ids)).await?;
    }
    // Rows elsewhere whose link to this table matched nothing (or more than
    // one record) and names one of the saved records.
    let linking = super::_entities::columns::Entity::find()
        .filter(super::_entities::columns::Column::LinkToTableId.eq(table_id))
        .filter(super::_entities::columns::Column::TableId.ne(table_id))
        .all(db)
        .await?;
    for column in linking {
        let rows = Entity::find()
            .filter(C::TableId.eq(column.table_id))
            .filter(C::Status.eq("open"))
            .filter(sea_orm::sea_query::Expr::cust(
                "problems::text ~ '\"kind\": ?\"(NoMatch|SeveralMatches)\"'",
            ))
            .all(db)
            .await?;
        let mut by_import: BTreeMap<i64, Vec<i64>> = BTreeMap::new();
        for r in rows {
            let named = currents(&r).get(&column.id).is_some_and(|c| labels.contains(&normalise_key(&c.text())));
            if named {
                by_import.entry(r.import_id).or_default().push(r.id);
            }
        }
        for (import_id, ids) in by_import {
            recheck_rows(db, column.table_id, import_id, Some(&ids)).await?;
        }
    }
    Ok(())
}

/// Re-checks the open rows of one import against the table as it now is
/// (after the import committed), skipping rows someone is fixing.
///
/// # Errors
/// On a database error.
pub async fn recheck_import(
    db: &DatabaseConnection,
    table_id: i64,
    import_id: i64,
) -> std::result::Result<(), DbErr> {
    recheck_rows(db, table_id, import_id, None).await
}

/// Re-checks open rows of one import (all, or those given), skipping rows
/// someone is fixing.
async fn recheck_rows(
    db: &DatabaseConnection,
    table_id: i64,
    import_id: i64,
    only: Option<&[i64]>,
) -> std::result::Result<(), DbErr> {
    let txn = db.begin().await?;
    let Ok(table) = TableDef::load(&txn, table_id).await else {
        return Ok(());
    };
    let mut q = Entity::find()
        .filter(super::_entities::rows_to_fix::Column::ImportId.eq(import_id))
        .filter(super::_entities::rows_to_fix::Column::Status.eq("open"));
    if let Some(ids) = only {
        q = q.filter(super::_entities::rows_to_fix::Column::Id.is_in(ids.to_vec()));
    }
    let rows = q
        .lock_with_behavior(
            sea_orm::sea_query::LockType::Update,
            sea_orm::sea_query::LockBehavior::SkipLocked,
        )
        .all(&txn)
        .await?;
    let readings = readings(&txn, &table, import_id, &ReadingChoices::default()).await?;
    let cell_sets: Vec<Cells> = rows.iter().map(currents).collect();
    let refs: Vec<&Cells> = cell_sets.iter().collect();
    let links = link_indexes(&txn, &table, &refs).await?;
    let match_column = imports::Entity::find_by_id(import_id)
        .one(&txn)
        .await?
        .and_then(|i| i.match_column_id);
    for (row, cells) in rows.iter().zip(&cell_sets) {
        let how = RowAction::of(row, match_column);
        let (_, problems, _) = evaluate(&txn, &table, &how, cells, &readings, &links).await?;
        let mut active: ActiveModel = row.clone().into();
        active.fits_now = Set(problems.is_empty());
        active.problems = Set(problems_json(&problems));
        active.update(&txn).await?;
    }
    txn.commit().await
}

// ---------------------------------------------------------------------------
// Export.

/// The rows I see, as an .xlsx with each row's current values: from one
/// import, Row, Reason, then that file's columns in order (skipped columns
/// with the file's values); from several, Row, File, Reason, then the
/// table's columns.
///
/// # Errors
/// 404 when I can't view the table.
pub async fn export(
    db: &DatabaseConnection,
    access: &Access,
    table_id: i64,
    filter: &Filter,
) -> Result<Vec<u8>> {
    let table = TableDef::load(db, table_id)
        .await
        .map_err(|_| Error::NotFound)?;
    access.require(&table.table, Right::View)?;
    let rows = filtered(db, table_id, filter).await?;
    let names = file_names(db, &rows).await?;
    let mut imports_seen: Vec<i64> = rows.iter().map(|r| r.import_id).collect();
    imports_seen.sort_unstable();
    imports_seen.dedup();
    let mut sheet: Vec<Vec<Out>> = Vec::new();
    let text = |s: String| Out::Text(s);
    // With no rows and no import to take the file's columns from, the
    // table's columns.
    if imports_seen.len() == 1 || (imports_seen.is_empty() && filter.import.is_some()) {
        let import_id = imports_seen
            .first()
            .copied()
            .or(filter.import)
            .unwrap_or_default();
        let file_columns = import_columns::Entity::find()
            .filter(import_columns::Column::ImportId.eq(import_id))
            .order_by_asc(import_columns::Column::Position)
            .all(db)
            .await?;
        let mut header = vec!["Row".to_string(), "Reason".to_string()];
        header.extend(
            file_columns
                .iter()
                .map(|c| c.name.clone().unwrap_or_else(|| c.header.clone())),
        );
        sheet.push(header.into_iter().map(text).collect());
        for row in &rows {
            let current = currents(row);
            let originals = originals(row);
            let mut line = vec![Out::Number(f64::from(u32::try_from(row.row_number).unwrap_or(u32::MAX))), text(reason_text(&problems_of(row)))];
            for c in &file_columns {
                let position = u32::try_from(c.position).unwrap_or(u32::MAX);
                let value = match c.column_id {
                    Some(id) if c.action != "skipped" => current.get(&id).map(Out::of_current),
                    _ => originals.get(&position).map(|o| Out::of_held(o.held.as_ref())),
                };
                line.push(value.unwrap_or_else(|| text(String::new())));
            }
            sheet.push(line);
        }
    } else {
        let mut header = vec!["Row".to_string(), "File".to_string(), "Reason".to_string()];
        header.extend(table.columns.iter().map(|c| c.name.clone()));
        sheet.push(header.into_iter().map(text).collect());
        for row in &rows {
            let current = currents(row);
            let mut line = vec![
                Out::Number(f64::from(u32::try_from(row.row_number).unwrap_or(u32::MAX))),
                text(names.get(&row.import_id).cloned().unwrap_or_default()),
                text(reason_text(&problems_of(row))),
            ];
            line.extend(table.columns.iter().map(|c| {
                current.get(&c.id).map_or_else(|| text(String::new()), Out::of_current)
            }));
            sheet.push(line);
        }
    }
    let mut book = rust_xlsxwriter::Workbook::new();
    let ws = book.add_worksheet();
    ws.set_name("Rows to fix")
        .map_err(|e| Error::Message(e.to_string()))?;
    for (r, line) in sheet.iter().enumerate() {
        for (c, value) in line.iter().enumerate() {
            let (r, c) = (
                u32::try_from(r).unwrap_or(u32::MAX),
                u16::try_from(c).unwrap_or(u16::MAX),
            );
            match value {
                Out::Number(n) => ws.write_number(r, c, *n).map(|_| ()),
                Out::Text(t) if t.is_empty() => Ok(()),
                Out::Text(t) => ws.write_string(r, c, t).map(|_| ()),
            }
            .map_err(|e| Error::Message(e.to_string()))?;
        }
    }
    book.save_to_buffer()
        .map_err(|e| Error::Message(e.to_string()))
}

/// One exported cell: a number the file holds stays a number; typed text
/// and everything else is written as the file shows it.
enum Out {
    Text(String),
    Number(f64),
}

impl Out {
    fn of_held(held: Option<&crate::spreadsheet::HeldCell>) -> Self {
        let Some(h) = held else { return Self::Text(String::new()) };
        let cell = crate::spreadsheet::Cell::from_held(h);
        match (&cell.held, &cell.format.kind) {
            (crate::spreadsheet::Held::Number(n), kind)
                if !matches!(kind, crate::spreadsheet::formats::FormatKind::Date { .. }) =>
            {
                Self::Number(*n)
            }
            _ => Self::Text(cell.written()),
        }
    }

    fn of_current(current: &Current) -> Self {
        match &current.typed {
            Some(t) => Self::Text(t.clone()),
            None => Self::of_held(current.held.as_ref()),
        }
    }
}

/// Open waiting rows from one import ("4 of 18 left to fix").
///
/// # Errors
/// On a database error.
pub async fn open_count_of_import(db: &DatabaseConnection, import_id: i64) -> std::result::Result<u32, DbErr> {
    use sea_orm::PaginatorTrait;
    let n = Entity::find()
        .filter(super::_entities::rows_to_fix::Column::ImportId.eq(import_id))
        .filter(super::_entities::rows_to_fix::Column::Status.eq("open"))
        .count(db)
        .await?;
    Ok(u32::try_from(n).unwrap_or(u32::MAX))
}
