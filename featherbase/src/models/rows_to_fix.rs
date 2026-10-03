//! Rows to fix: every row that couldn't join a table waits here, with its
//! original cells, its current cells, its problems and what it will do once
//! it fits. Fixing re-reads a cell with the choices its import made, re-checks
//! the table's rules, and saves through `records::save`, the one row-save path.
//!
//! The interface is the functions on [`Model`]-free module level: `insert`
//! (from an import), `list`, `edit`, `save`, `discard`, `group_fix`,
//! `export` and `recheck`. Cells are stored as text plus, when they fit, the
//! typed value, so a cell nobody edits is never re-parsed.

use std::collections::{BTreeMap, HashMap};

pub use super::_entities::rows_to_fix::{ActiveModel, Entity, Model};
use loco_rs::prelude::*;
use sea_orm::{
    ActiveValue::Set, ColumnTrait, ConnectionTrait, DatabaseBackend, DatabaseTransaction,
    EntityTrait, QueryFilter, QueryOrder, Statement, TransactionTrait,
};
use serde::{Deserialize, Serialize};
use serde_json::json;

use super::{
    _entities::{added_records, columns, import_columns, imports, tables, users},
    access::{Access, Right},
    records::{self, RowWrite, SaveNote, SaveResult},
    spreadsheet_import::{links::LinkIndex, plan::ColumnPlan, run::LOCK_TABLE},
    table_design::{ColumnInfo, TableDef},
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
            self, numbers, reasons::Problem, ColumnType, Decimals, Reading, ReadingChoices, Reason,
            Value,
        },
        formats::Currency,
        Cell,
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

// ---------------------------------------------------------------------------
// Storage: Postgres jsonb can't hold a NUL, so text is escaped reversibly.

fn escape(text: &str) -> String {
    text.replace('\\', "\\\\").replace('\0', "\\0")
}

fn unescape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('0') => out.push('\0'),
                Some(other) => out.push(other),
                None => out.push('\\'),
            }
        } else {
            out.push(c);
        }
    }
    out
}

/// A current cell: the text as written or typed, and its value when it fits.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
struct Current {
    text: String,
    #[serde(default)]
    value: Option<Value>,
    /// The file's text for this column, kept for "see the original".
    #[serde(default)]
    original: Option<String>,
}

/// An original cell: the file column's header and its text.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct Original {
    header: String,
    text: String,
}

/// One stored problem, with the column it belongs to.
#[derive(Clone, Debug, Serialize, Deserialize)]
struct StoredProblem {
    column_id: i64,
    problem: Problem,
}

fn currents(row: &Model) -> BTreeMap<i64, Current> {
    serde_json::from_value::<BTreeMap<String, Current>>(row.current_cells.clone())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(k, v)| {
            Some((
                k.parse().ok()?,
                Current {
                    text: unescape(&v.text),
                    value: v.value,
                    original: v.original.map(|o| unescape(&o)),
                },
            ))
        })
        .collect()
}

fn currents_json(cells: &BTreeMap<i64, Current>) -> serde_json::Value {
    serde_json::Value::Object(
        cells
            .iter()
            .map(|(k, v)| {
                (
                    k.to_string(),
                    json!({
                        "text": escape(&v.text),
                        "value": v.value,
                        "original": v.original.as_deref().map(escape),
                    }),
                )
            })
            .collect(),
    )
}

fn originals(row: &Model) -> BTreeMap<u32, Original> {
    serde_json::from_value::<BTreeMap<String, Original>>(row.original_cells.clone())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(k, v)| {
            Some((
                k.parse().ok()?,
                Original {
                    header: v.header,
                    text: unescape(&v.text),
                },
            ))
        })
        .collect()
}

fn problems_of(row: &Model) -> Vec<StoredProblem> {
    serde_json::from_value::<Vec<StoredProblem>>(row.problems.clone())
        .unwrap_or_default()
        .into_iter()
        .map(|mut p| {
            p.problem.value = p.problem.value.map(|v| unescape(&v));
            p
        })
        .collect()
}

fn problems_json(problems: &[StoredProblem]) -> serde_json::Value {
    json!(problems
        .iter()
        .map(|p| {
            let mut p = p.clone();
            p.problem.value = p.problem.value.map(|v| escape(&v));
            p
        })
        .collect::<Vec<_>>())
}

fn reason_text(problems: &[StoredProblem]) -> String {
    problems
        .iter()
        .map(|p| p.problem.to_string())
        .collect::<Vec<_>>()
        .join("; ")
}

// ---------------------------------------------------------------------------
// From an import.

/// One row the import sends here.
pub struct Waiting<'a> {
    pub row_number: u32,
    /// The file's cells as written, by file column.
    pub original: &'a [(u32, String)],
    /// Values read, aligned with the table's columns.
    pub values: Vec<Option<Value>>,
    pub problems: Vec<Problem>,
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
    // Table columns in order are the kept file columns in order.
    let kept: Vec<&ColumnPlan> = file_columns.iter().filter(|c| !c.skipped).collect();
    let by_name: HashMap<&str, i64> = table
        .columns
        .iter()
        .map(|c| (c.name.as_str(), c.id))
        .collect();
    let models = rows.into_iter().map(|w| {
        let original: BTreeMap<u32, &String> = w.original.iter().map(|(c, t)| (*c, t)).collect();
        let mut current = BTreeMap::new();
        for (i, column) in table.columns.iter().enumerate() {
            let text = kept
                .get(i)
                .and_then(|plan| original.get(&plan.position))
                .map(|t| (*t).clone())
                .unwrap_or_default();
            current.insert(
                column.id,
                Current {
                    original: Some(text.clone()),
                    text,
                    value: w.values.get(i).cloned().flatten(),
                },
            );
        }
        let originals: serde_json::Value = serde_json::Value::Object(
            file_columns
                .iter()
                .map(|plan| {
                    (
                        plan.position.to_string(),
                        json!({
                            "header": plan.header,
                            "text": escape(original.get(&plan.position).map_or("", |t| t.as_str())),
                        }),
                    )
                })
                .collect(),
        );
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
            original_cells: Set(originals),
            current_cells: Set(currents_json(&current)),
            action: Set("add".into()),
            problems: Set(problems_json(&problems)),
            status: Set("open".into()),
            version: Set(1),
            fits_now: Set(false),
            ..Default::default()
        }
    });
    let models: Vec<ActiveModel> = models.collect();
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
    rows: &[&BTreeMap<i64, Current>],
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
        let texts: Vec<&str> = rows
            .iter()
            .filter_map(|r| r.get(&column.id).map(|c| c.text.as_str()))
            .collect();
        out.insert(column.id, LinkIndex::load(db, &target, texts).await?);
    }
    Ok(out)
}

/// Reads every cell and checks the table's rules: the values, and the
/// problems (value problems first, then rules).
async fn evaluate(
    db: &impl ConnectionTrait,
    table: &TableDef,
    cells: &BTreeMap<i64, Current>,
    readings: &HashMap<i64, ReadingChoices>,
    links: &HashMap<i64, LinkIndex>,
) -> std::result::Result<(Vec<Option<Value>>, Vec<StoredProblem>), DbErr> {
    let mut values = Vec::with_capacity(table.columns.len());
    let mut problems = Vec::new();
    for column in &table.columns {
        let current = cells.get(&column.id).cloned().unwrap_or_default();
        if current.text.trim().is_empty() {
            values.push(None);
            continue;
        }
        if let Some(v) = current.value {
            values.push(Some(v));
            continue;
        }
        let cell = Cell::text(current.text.clone());
        let how = readings.get(&column.id).cloned().unwrap_or_default();
        let reading = match (column.spec.kind, links.get(&column.id)) {
            (ColumnType::Link, Some(ix)) => {
                cell_values::read_link(Some(&cell), &column.spec, &how, ix)
            }
            _ => cell_values::read(Some(&cell), &column.spec, &how),
        };
        match reading {
            Reading::Fits { value, .. } => values.push(Some(value)),
            Reading::Blank => values.push(None),
            Reading::DoesNotFit(reason) => {
                problems.push(StoredProblem {
                    column_id: column.id,
                    problem: Problem {
                        column: column.name.clone(),
                        value: Some(current.text.clone()),
                        reason,
                    },
                });
                values.push(None);
            }
        }
    }
    let value_problem_columns: Vec<i64> = problems.iter().map(|p| p.column_id).collect();
    let rules = records::check_new_rows(db, table, std::slice::from_ref(&values)).await?;
    for p in rules.into_iter().flatten() {
        let column_id = table
            .columns
            .iter()
            .find(|c| c.name == p.column)
            .map_or(0, |c| c.id);
        // A blank that is only blank because its value didn't fit isn't
        // reported twice.
        if p.reason == Reason::Blank && value_problem_columns.contains(&column_id) {
            continue;
        }
        problems.push(StoredProblem {
            column_id,
            problem: p,
        });
    }
    Ok((values, problems))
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
            let text = cell.map(|v| v.text.clone()).unwrap_or_default();
            let original = cell.and_then(|v| v.original.clone()).filter(|o| *o != text);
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
        can_fix: can_fix(access, table.table.id),
        can_save: can_save(access, table.table.id, row),
        discarded_reason: row.discarded_reason.clone(),
    }
}

async fn file_names(db: &DatabaseConnection, rows: &[Model]) -> Result<HashMap<i64, String>> {
    let ids: Vec<i64> = rows.iter().map(|r| r.import_id).collect();
    Ok(imports::Entity::find()
        .filter(imports::Column::Id.is_in(ids))
        .all(db)
        .await?
        .into_iter()
        .map(|i| (i.id, i.file_name))
        .collect())
}

/// What a filter asks for.
#[derive(Debug, Default, Deserialize)]
pub struct Filter {
    pub status: Option<String>,
    pub import: Option<i64>,
    pub problem: Option<String>,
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

fn fix_offers(table: &TableDef, rows: &[Model], access: &Access) -> Vec<FixOffer> {
    let changes_columns = access.can(table.table.id, Right::ChangeColumns);
    let mut round: BTreeMap<i64, u32> = BTreeMap::new();
    let mut options: BTreeMap<(i64, String), u32> = BTreeMap::new();
    let mut blanks: BTreeMap<i64, u32> = BTreeMap::new();
    let mut long: BTreeMap<i64, u32> = BTreeMap::new();
    for row in rows {
        for p in problems_of(row) {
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
    for (column_id, count) in round {
        out.push(FixOffer {
            kind: "round".into(),
            column_id,
            label: format!("Round all {count}"),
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
) -> Result<RowsToFixView> {
    let table = TableDef::load(db, table_id)
        .await
        .map_err(|_| Error::NotFound)?;
    access.require(&table.table, Right::View)?;
    let rows = filtered(db, table_id, filter).await?;
    let names = file_names(db, &rows).await?;
    let all_open = filtered(db, table_id, &Filter::default()).await?;
    let all_names = file_names(db, &all_open).await?;
    let mut problems: Vec<String> = all_open
        .iter()
        .flat_map(problems_of)
        .map(|p| p.problem.reason.group_text())
        .collect();
    problems.sort();
    problems.dedup();
    let mut imports: Vec<ImportFilter> = all_names
        .into_iter()
        .map(|(id, file_name)| ImportFilter { id, file_name })
        .collect();
    imports.sort_by_key(|i| i.id);
    Ok(RowsToFixView {
        open_count: u32::try_from(all_open.len()).unwrap_or(u32::MAX),
        columns: headers(&table),
        rows: rows
            .iter()
            .map(|r| {
                view(
                    r,
                    &table,
                    names.get(&r.import_id).map_or("", String::as_str),
                    access,
                )
            })
            .collect(),
        fixes: if can_fix(access, table_id) {
            fix_offers(&table, &all_open, access)
        } else {
            Vec::new()
        },
        imports,
        problems,
        can_fix: can_fix(access, table_id),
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
type Checked = (Vec<Option<Value>>, Vec<StoredProblem>);

async fn save_if_fits(
    txn: &DatabaseTransaction,
    table: &TableDef,
    row: &Model,
    cells: &BTreeMap<i64, Current>,
    (values, problems): Checked,
    fixer: &Fixer<'_>,
    note: Option<String>,
) -> std::result::Result<Model, DbErr> {
    let actor = fixer.actor;
    let allowed = can_save(fixer.access, table.table.id, row);
    let mut active: ActiveModel = row.clone().into();
    active.current_cells = Set(currents_json(cells));
    active.updated_by = Set(Some(actor));
    active.version = Set(row.version + 1);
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
    match records::save(txn, table, &[RowWrite::Add(values)], &note)
        .await?
        .pop()
    {
        Some(SaveResult::Saved { id }) => {
            added_records::ActiveModel {
                import_id: Set(row.import_id),
                record_id: Set(id),
                ..Default::default()
            }
            .insert(txn)
            .await?;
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
    if row.status != "open" {
        return Err(conflict("This row is no longer waiting."));
    }
    // 1. Keep the edit (the row only, no table lock).
    let txn = db.begin().await?;
    txn.execute_unprepared("SET LOCAL lock_timeout = '3s'")
        .await?;
    let locked = Entity::find_by_id(id)
        .lock_exclusive()
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;
    if locked.version != version {
        let who = match locked.updated_by {
            Some(u) => users::Entity::find_by_id(u)
                .one(&txn)
                .await?
                .map_or_else(|| "Someone".into(), |u| u.name),
            None => "Someone".into(),
        };
        return Err(Error::CustomError(
            axum::http::StatusCode::CONFLICT,
            loco_rs::controller::ErrorDetail {
                error: Some("conflict".into()),
                description: Some(format!(
                    "{who} changed this row while you were editing it. Your change wasn't saved."
                )),
                errors: Some(json!(view(&locked, &table, "", access))),
            },
        ));
    }
    let mut cells = currents(&locked);
    for e in edits {
        if table.columns.iter().any(|c| c.id == e.column_id) {
            let original = cells.get(&e.column_id).and_then(|c| c.original.clone());
            cells.insert(
                e.column_id,
                Current {
                    text: e.text.clone(),
                    value: None,
                    original,
                },
            );
        }
    }
    let mut active: ActiveModel = locked.clone().into();
    active.current_cells = Set(currents_json(&cells));
    active.version = Set(locked.version + 1);
    active.updated_by = Set(Some(user.id));
    let kept = active.update(&txn).await?;
    txn.commit().await?;

    // 2. Check it, and save it if it fits.
    let txn = begin_fix(db, &table.table).await?;
    let result = check_and_save(
        &txn,
        &table,
        &kept,
        &cells,
        &Fixer {
            access,
            actor: user.id,
            mine,
        },
        None,
    )
    .await;
    let saved = result.map_err(|e| map_lock_error(&table.table, e))?;
    txn.commit().await?;
    let names = file_names(db, std::slice::from_ref(&saved)).await?;
    Ok(view(
        &saved,
        &table,
        names.get(&saved.import_id).map_or("", String::as_str),
        access,
    ))
}

async fn check_and_save(
    txn: &DatabaseTransaction,
    table: &TableDef,
    row: &Model,
    cells: &BTreeMap<i64, Current>,
    fixer: &Fixer<'_>,
    note: Option<String>,
) -> std::result::Result<Model, DbErr> {
    let readings = readings(txn, table, row.import_id, fixer.mine).await?;
    let links = link_indexes(txn, table, &[cells]).await?;
    let checked = evaluate(txn, table, cells, &readings, &links).await?;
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
    let txn = begin_fix(db, &table.table).await?;
    let row = Entity::find_by_id(id)
        .lock_exclusive()
        .one(&txn)
        .await
        .map_err(|e| map_lock_error(&table.table, e))?
        .ok_or(Error::NotFound)?;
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
    txn.commit().await?;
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
    let mut active: ActiveModel = row.clone().into();
    active.status = Set("discarded".into());
    active.discarded_reason = Set(Some(reason.trim().to_string()));
    active.version = Set(row.version + 1);
    active.updated_by = Set(Some(user.id));
    let saved = active.update(db).await?;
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
    // Design changes take the tables row next (lock order 6.1).
    if changes_columns {
        txn.execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "SELECT id FROM tables WHERE id = $1 FOR UPDATE",
            [table_id.into()],
        ))
        .await
        .map_err(|e| map_lock_error(&table.table, e))?;
        let model = columns::Entity::find_by_id(column.id)
            .one(&txn)
            .await?
            .ok_or(Error::NotFound)?;
        let mut active: columns::ActiveModel = model.clone().into();
        match req.kind.as_str() {
            "add_option" => {
                let value = req.value.clone().unwrap_or_default().trim().to_string();
                let mut options: Vec<String> = model
                    .options
                    .as_ref()
                    .and_then(|o| serde_json::from_value(o.clone()).ok())
                    .unwrap_or_default();
                if !options.iter().any(|o| o.eq_ignore_ascii_case(&value)) {
                    options.push(value);
                }
                active.options = Set(Some(json!(options)));
            }
            _ => active.col_type = Set(ColumnType::LongText.label().to_string()),
        }
        active.update(&txn).await?;
        txn.execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "UPDATE tables SET design_version = design_version + 1, updated_at = now() WHERE id = $1",
            [table_id.into()],
        ))
        .await?;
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
    let rows = Entity::find()
        .filter(super::_entities::rows_to_fix::Column::TableId.eq(table_id))
        .filter(super::_entities::rows_to_fix::Column::Status.eq("open"))
        .lock_exclusive()
        .all(&txn)
        .await
        .map_err(|e| map_lock_error(&table.table, e))?;
    let mut saved = 0u32;
    for row in rows {
        if req.rows.as_ref().is_some_and(|ids| !ids.contains(&row.id)) {
            continue;
        }
        if !problems_of(&row).iter().any(wanted) {
            continue;
        }
        let mut cells = currents(&row);
        let note = match req.kind.as_str() {
            "round" => {
                let text = cells
                    .get(&column.id)
                    .map(|c| c.text.clone())
                    .unwrap_or_default();
                let Some(r) = rounded(&text, &column) else {
                    continue;
                };
                let original = cells.get(&column.id).and_then(|c| c.original.clone());
                cells.insert(
                    column.id,
                    Current {
                        text: r,
                        value: None,
                        original,
                    },
                );
                Some(format!("rounded from {text}"))
            }
            "fill" => {
                let value = req.value.clone().unwrap_or_default();
                let original = cells.get(&column.id).and_then(|c| c.original.clone());
                cells.insert(
                    column.id,
                    Current {
                        text: value,
                        value: None,
                        original,
                    },
                );
                Some("filled in Rows to fix".into())
            }
            _ => {
                // The column changed: its cell is read again.
                if let Some(c) = cells.get_mut(&column.id) {
                    c.value = None;
                }
                None
            }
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
        if after.status == "added" {
            saved += 1;
        }
    }
    txn.commit().await?;
    Ok(saved)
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
    let txn = db.begin().await?;
    let Ok(table) = TableDef::load(&txn, table_id).await else {
        return Ok(());
    };
    let rows = Entity::find()
        .filter(super::_entities::rows_to_fix::Column::ImportId.eq(import_id))
        .filter(super::_entities::rows_to_fix::Column::Status.eq("open"))
        .lock_with_behavior(
            sea_orm::sea_query::LockType::Update,
            sea_orm::sea_query::LockBehavior::SkipLocked,
        )
        .all(&txn)
        .await?;
    let readings = readings(&txn, &table, import_id, &ReadingChoices::default()).await?;
    let cell_sets: Vec<BTreeMap<i64, Current>> = rows.iter().map(currents).collect();
    let refs: Vec<&BTreeMap<i64, Current>> = cell_sets.iter().collect();
    let links = link_indexes(&txn, &table, &refs).await?;
    for (row, cells) in rows.iter().zip(&cell_sets) {
        let (_, problems) = evaluate(&txn, &table, cells, &readings, &links).await?;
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
    let mut sheet: Vec<Vec<String>> = Vec::new();
    if imports_seen.len() <= 1 {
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
        sheet.push(header);
        for row in &rows {
            let current = currents(row);
            let originals = originals(row);
            let mut line = vec![row.row_number.to_string(), reason_text(&problems_of(row))];
            for c in &file_columns {
                let position = u32::try_from(c.position).unwrap_or(u32::MAX);
                let text = match c.column_id {
                    Some(id) if c.action != "skipped" => current.get(&id).map(|v| v.text.clone()),
                    _ => originals.get(&position).map(|o| o.text.clone()),
                };
                line.push(text.unwrap_or_default());
            }
            sheet.push(line);
        }
    } else {
        let mut header = vec!["Row".to_string(), "File".to_string(), "Reason".to_string()];
        header.extend(table.columns.iter().map(|c| c.name.clone()));
        sheet.push(header);
        for row in &rows {
            let current = currents(row);
            let mut line = vec![
                row.row_number.to_string(),
                names.get(&row.import_id).cloned().unwrap_or_default(),
                reason_text(&problems_of(row)),
            ];
            line.extend(table.columns.iter().map(|c| {
                current
                    .get(&c.id)
                    .map(|v| v.text.clone())
                    .unwrap_or_default()
            }));
            sheet.push(line);
        }
    }
    let mut book = rust_xlsxwriter::Workbook::new();
    let ws = book.add_worksheet();
    ws.set_name("Rows to fix")
        .map_err(|e| Error::Message(e.to_string()))?;
    for (r, line) in sheet.iter().enumerate() {
        for (c, text) in line.iter().enumerate() {
            let (r, c) = (
                u32::try_from(r).unwrap_or(u32::MAX),
                u16::try_from(c).unwrap_or(u16::MAX),
            );
            if r > 0 && c == 0 {
                if let Ok(n) = text.parse::<f64>() {
                    ws.write_number(r, c, n)
                        .map_err(|e| Error::Message(e.to_string()))?;
                    continue;
                }
            }
            ws.write_string(r, c, text)
                .map_err(|e| Error::Message(e.to_string()))?;
        }
    }
    book.save_to_buffer()
        .map_err(|e| Error::Message(e.to_string()))
}
