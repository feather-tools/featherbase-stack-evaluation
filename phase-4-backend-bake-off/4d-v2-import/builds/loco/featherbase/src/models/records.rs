//! The one row-save path. Import, fixing a row and group fixes all save
//! through [`save`], which applies the table's own rules (required, key and
//! unique, compared ignoring letter case and spaces), writes the record with
//! version 1 and a history entry, and reports per row. The unique index is
//! the final guard: a batch that hits it is retried row by row inside a
//! savepoint, so one clashing row is refused and the rest are saved.

use std::collections::{HashMap, HashSet};

use loco_rs::prelude::*;
use sea_orm::{
    sea_query::{Alias, Expr, ExprTrait, Query, SimpleExpr},
    ActiveValue::Set,
    ConnectionTrait, DatabaseTransaction, EntityTrait, TransactionTrait,
};
use serde_json::json;

use super::{
    _entities::record_changes,
    table_design::{key_column, table_ref, value_column, ColumnInfo, TableDef},
};
use crate::{
    models::table_rules::{self, key_of, Checked, ExistingValues, Matched, Records, RuleColumn, RuleRow},
    spreadsheet::cell_values::{keys::normalise_key, reasons::Problem, ColumnType, Value},
};

/// One write. Values are aligned with `TableDef::columns`; `None` is blank.
#[derive(Clone, Debug)]
pub enum RowWrite {
    Add(Vec<Option<Value>>),
    /// New values for some columns of a record (by index); the others,
    /// and the match column, stay as stored.
    Update {
        id: i64,
        /// The version the change was decided on; another save since
        /// refuses it ("was changed meanwhile").
        version: Option<i32>,
        changes: Vec<(usize, Option<Value>)>,
    },
    /// Removes a record (undo), with a history entry holding its values.
    Remove { id: i64 },
}

#[derive(Clone, Debug, PartialEq)]
pub enum SaveResult {
    Saved { id: i64 },
    Refused(Vec<Problem>),
}

/// Why a save happened, for the history.
#[derive(Clone, Debug)]
pub struct SaveNote {
    pub actor: i64,
    /// "imported from suppliers.xlsx", "rounded"…
    pub note: Option<String>,
}

/// A stored value as a bound SQL value of the column's type.
fn bind(value: Option<&Value>, kind: ColumnType) -> sea_orm::Value {
    use sea_orm::Value as V;
    match (value, kind) {
        (Some(Value::Text(s)), _) => V::String(Some(s.clone())),
        (Some(Value::Whole(i) | Value::Link(i)), _) => V::BigInt(Some(*i)),
        (Some(Value::Decimal(d)), _) => V::BigDecimal(Some(Box::new(d.clone()))),
        (Some(Value::YesNo(b)), _) => V::Bool(Some(*b)),
        (Some(Value::Date(d)), _) => V::ChronoDate(Some(*d)),
        (Some(Value::Instant(t)), _) => V::ChronoDateTimeUtc(Some(*t)),
        (Some(Value::Choices(c)), _) => V::Array(
            sea_orm::sea_query::ArrayType::String,
            Some(Box::new(
                c.iter().map(|s| V::String(Some(s.clone()))).collect(),
            )),
        ),
        (None, ColumnType::MultipleChoice) => V::Array(sea_orm::sea_query::ArrayType::String, None),
        (None, ColumnType::WholeNumber | ColumnType::Link) => V::BigInt(None),
        (None, ColumnType::Number | ColumnType::Currency | ColumnType::Percent) => {
            V::BigDecimal(None)
        }
        (None, ColumnType::YesNo) => V::Bool(None),
        (None, ColumnType::Date) => V::ChronoDate(None),
        (None, ColumnType::DateTime) => V::ChronoDateTimeUtc(None),
        (None, _) => V::String(None),
    }
}

fn key_text(value: Option<&Value>) -> sea_orm::Value {
    sea_orm::Value::String(value.map(|v| match v {
        Value::Text(s) => normalise_key(s),
        other => key_of(other),
    }))
}

/// Values of unique columns already in the table, among those given.
async fn existing_unique<C: ConnectionTrait>(
    db: &C,
    table: &TableDef,
    column: &ColumnInfo,
    candidates: &[&Value],
) -> Result<HashSet<String>, DbErr> {
    if candidates.is_empty() {
        return Ok(HashSet::new());
    }
    let target = if column.has_key_text() {
        key_column(column.id)
    } else {
        value_column(column.id)
    };
    let values: Vec<SimpleExpr> = candidates
        .iter()
        .map(|v| {
            if column.has_key_text() {
                key_text(Some(v)).into()
            } else {
                bind(Some(v), column.spec.kind).into()
            }
        })
        .collect();
    let query = Query::select()
        .expr(Expr::col(target.clone()).cast_as(Alias::new("text")))
        .from(table_ref(table.table.id))
        .and_where(Expr::col(target).is_in(values))
        .to_owned();
    let rows = db.query_all(&query).await?;
    Ok(rows
        .into_iter()
        .filter_map(|r| r.try_get_by_index::<Option<String>>(0).ok().flatten())
        .map(|s| {
            if column.has_key_text() {
                s
            } else {
                normalise_stored(&s)
            }
        })
        .collect())
}

/// A number or date read back as text, in the form `key_of` produces.
fn normalise_stored(s: &str) -> String {
    s.parse::<bigdecimal::BigDecimal>()
        .map_or_else(|_| s.to_string(), |d| d.normalized().to_string())
}

/// Values already in the table, for the unique columns, among those given:
/// the table rules' "already exists" answers, from the database.
pub struct DbExisting {
    sets: Vec<HashSet<String>>,
}

impl ExistingValues for DbExisting {
    fn exists(&self, column: usize, key: &str) -> bool {
        self.sets.get(column).is_some_and(|s| s.contains(key))
    }
}

/// Loads, for each unique column, which of the rows' values the table holds.
///
/// # Errors
/// On a database error.
pub async fn existing<C: ConnectionTrait>(
    db: &C,
    table: &TableDef,
    rows: &[&[Checked]],
) -> Result<DbExisting, DbErr> {
    let mut sets = Vec::with_capacity(table.columns.len());
    for (ci, column) in table.columns.iter().enumerate() {
        if !column.unique {
            sets.push(HashSet::new());
            continue;
        }
        let present: Vec<&Value> = rows.iter().filter_map(|r| r.get(ci)?.value()).collect();
        sets.push(existing_unique(db, table, column, &present).await?);
    }
    Ok(DbExisting { sets })
}

/// The rules' view of a table's columns.
#[must_use]
pub fn rule_columns(table: &TableDef) -> Vec<RuleColumn> {
    table
        .columns
        .iter()
        .map(|c| RuleColumn {
            name: c.name.clone(),
            required: c.required,
            unique: c.unique,
        })
        .collect()
}

/// Checks the table's rules for rows about to be saved (the one checker,
/// with the table's own values).
///
/// # Errors
/// On a database error.
pub async fn check_rows<C: ConnectionTrait>(
    db: &C,
    table: &TableDef,
    rows: &[RuleRow<'_>],
) -> Result<Vec<Vec<Problem>>, DbErr> {
    let cells: Vec<&[Checked]> = rows.iter().map(|r| r.cells).collect();
    let existing = existing(db, table, &cells).await?;
    Ok(table_rules::check(&rule_columns(table), rows, &existing))
}

fn checked(values: &[Option<Value>]) -> Vec<Checked> {
    values
        .iter()
        .map(|v| v.clone().map_or(Checked::Blank, Checked::Value))
        .collect()
}

fn written(table: &TableDef, values: &[Option<Value>]) -> Vec<Option<String>> {
    table
        .columns
        .iter()
        .zip(values)
        .map(|(c, v)| {
            v.as_ref()
                .map(|v| crate::spreadsheet::cell_values::display(v, &c.spec, chrono_tz::Tz::UTC))
        })
        .collect()
}

async fn check_writes<C: ConnectionTrait>(
    db: &C,
    table: &TableDef,
    adds: &[Vec<Option<Value>>],
) -> Result<Vec<Vec<Problem>>, DbErr> {
    let cells: Vec<Vec<Checked>> = adds.iter().map(|v| checked(v)).collect();
    let texts: Vec<Vec<Option<String>>> = adds.iter().map(|v| written(table, v)).collect();
    let rows: Vec<RuleRow<'_>> = cells
        .iter()
        .zip(&texts)
        .enumerate()
        .map(|(i, (c, w))| RuleRow {
            number: u32::try_from(i + 1).unwrap_or(u32::MAX),
            cells: c,
            written: w,
        })
        .collect();
    check_rows(db, table, &rows).await
}

async fn insert_rows<C: ConnectionTrait>(
    db: &C,
    table: &TableDef,
    rows: &[&Vec<Option<Value>>],
    note: &SaveNote,
) -> Result<Vec<i64>, DbErr> {
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let mut insert = Query::insert();
    insert.into_table(table_ref(table.table.id));
    let mut names = vec![Alias::new("created_by"), Alias::new("updated_by")];
    for column in &table.columns {
        names.push(value_column(column.id));
        if column.has_key_text() {
            names.push(key_column(column.id));
        }
    }
    insert.columns(names);
    for row in rows {
        let mut values: Vec<SimpleExpr> = vec![note.actor.into(), note.actor.into()];
        for (ci, column) in table.columns.iter().enumerate() {
            let v = row.get(ci).and_then(Option::as_ref);
            values.push(bind(v, column.spec.kind).into());
            if column.has_key_text() {
                values.push(key_text(v).into());
            }
        }
        insert
            .values(values)
            .map_err(|e| DbErr::Custom(e.to_string()))?;
    }
    insert.returning_col(Alias::new("id"));
    let result = db.query_all(&insert).await?;
    let ids: Vec<i64> = result
        .into_iter()
        .map(|r| r.try_get_by_index::<i64>(0))
        .collect::<Result<_, _>>()?;

    let history = ids.iter().zip(rows).map(|(id, row)| {
        let changes: serde_json::Map<String, serde_json::Value> = table
            .columns
            .iter()
            .enumerate()
            .filter_map(|(ci, c)| {
                row.get(ci)
                    .and_then(Option::as_ref)
                    .map(|v| (c.id.to_string(), json!(v)))
            })
            .collect();
        record_changes::ActiveModel {
            table_id: Set(table.table.id),
            record_id: Set(*id),
            version: Set(1),
            changed_by: Set(note.actor),
            kind: Set("added".into()),
            changes: Set(serde_json::Value::Object(changes)),
            note: Set(note.note.clone()),
            ..Default::default()
        }
    });
    record_changes::Entity::insert_many(history)
        .exec(db)
        .await?;
    Ok(ids)
}

/// Saves writes through the table's rules. Rows that break a rule are
/// refused with their problems; the rest are saved.
///
/// # Errors
/// On a database error other than a refused row.
pub async fn save(
    db: &DatabaseTransaction,
    table: &TableDef,
    writes: &[RowWrite],
    note: &SaveNote,
) -> Result<Vec<SaveResult>, DbErr> {
    let mut results: Vec<Option<SaveResult>> = vec![None; writes.len()];
    let add_at: Vec<usize> = (0..writes.len())
        .filter(|i| matches!(writes[*i], RowWrite::Add(_)))
        .collect();
    let adds: Vec<Vec<Option<Value>>> = add_at
        .iter()
        .map(|i| match &writes[*i] {
            RowWrite::Add(v) => v.clone(),
            RowWrite::Update { .. } | RowWrite::Remove { .. } => unreachable!("filtered to adds"),
        })
        .collect();
    for (i, w) in writes.iter().enumerate() {
        match w {
            RowWrite::Update { id, version, changes } => {
                results[i] = Some(update_row(db, table, *id, *version, changes, note).await?);
            }
            RowWrite::Remove { id } => results[i] = Some(remove_row(db, table, *id, note).await?),
            RowWrite::Add(_) => {}
        }
    }
    let add_results = save_adds(db, table, &adds, note).await?;
    for (i, r) in add_at.into_iter().zip(add_results) {
        results[i] = Some(r);
    }
    Ok(results.into_iter().map(|r| r.expect("every write has a result")).collect())
}

/// Saves new records through the table's rules.
async fn save_adds(
    db: &DatabaseTransaction,
    table: &TableDef,
    adds: &[Vec<Option<Value>>],
    note: &SaveNote,
) -> Result<Vec<SaveResult>, DbErr> {
    let problems = check_writes(db, table, adds).await?;
    let fitting: Vec<usize> = (0..adds.len())
        .filter(|i| problems[*i].is_empty())
        .collect();
    let mut results: Vec<SaveResult> = problems
        .iter()
        .map(|p| SaveResult::Refused(p.clone()))
        .collect();

    let batch: Vec<&Vec<Option<Value>>> = fitting.iter().map(|i| &adds[*i]).collect();
    let savepoint = db.begin().await?;
    match insert_rows(&savepoint, table, &batch, note).await {
        Ok(ids) => {
            savepoint.commit().await?;
            for (i, id) in fitting.iter().zip(ids) {
                results[*i] = SaveResult::Saved { id };
            }
        }
        Err(e) if is_unique_violation(&e) => {
            savepoint.rollback().await?;
            // Someone saved the same key meanwhile: retry one by one.
            for i in fitting {
                let one = db.begin().await?;
                match insert_rows(&one, table, &[&adds[i]], note).await {
                    Ok(ids) => {
                        one.commit().await?;
                        results[i] = SaveResult::Saved { id: ids[0] };
                    }
                    Err(e) if is_unique_violation(&e) => {
                        one.rollback().await?;
                        results[i] = SaveResult::Refused(
                            check_writes(db, table, &[adds[i].clone()])
                                .await?
                                .pop()
                                .unwrap_or_default(),
                        );
                    }
                    Err(e) => return Err(e),
                }
            }
        }
        Err(e) => return Err(e),
    }
    Ok(results)
}

/// Updates one record's changed columns, bumping its version and writing a
/// history entry with the old and new values. The unique index is the
/// guard: a clash is refused with "already exists" on that column.
async fn update_row(
    db: &DatabaseTransaction,
    table: &TableDef,
    id: i64,
    version: Option<i32>,
    changes: &[(usize, Option<Value>)],
    note: &SaveNote,
) -> Result<SaveResult, DbErr> {
    let Some(before) = list_by_ids(db, table, &[id]).await?.0.pop() else {
        return Ok(SaveResult::Refused(Vec::new()));
    };
    if changes.is_empty() {
        return Ok(SaveResult::Saved { id });
    }
    if version.is_some_and(|v| v != before.version) {
        return Ok(SaveResult::Refused(vec![changed_meanwhile(table, changes)]));
    }
    let mut update = Query::update();
    update.table(table_ref(table.table.id));
    let mut values: Vec<(Alias, SimpleExpr)> = vec![
        (Alias::new("version"), Expr::col(Alias::new("version")).add(1)),
        (Alias::new("updated_by"), note.actor.into()),
        (Alias::new("updated_at"), Expr::current_timestamp()),
    ];
    for (ci, v) in changes {
        let column = &table.columns[*ci];
        values.push((value_column(column.id), bind(v.as_ref(), column.spec.kind).into()));
        if column.has_key_text() {
            values.push((key_column(column.id), key_text(v.as_ref()).into()));
        }
    }
    update.values(values);
    update.and_where(Expr::col(Alias::new("id")).eq(id));
    if let Some(v) = version {
        update.and_where(Expr::col(Alias::new("version")).eq(v));
    }
    let savepoint = db.begin().await?;
    match savepoint.execute(&update).await {
        Ok(done) if done.rows_affected() == 0 => {
            savepoint.rollback().await?;
            return Ok(SaveResult::Refused(vec![changed_meanwhile(table, changes)]));
        }
        Ok(_) => savepoint.commit().await?,
        Err(e) if is_unique_violation(&e) => {
            savepoint.rollback().await?;
            let problems = changes
                .iter()
                .filter(|(ci, v)| table.columns[*ci].unique && v.is_some())
                .map(|(ci, v)| Problem {
                    column: table.columns[*ci].name.clone(),
                    value: v.as_ref().map(|v| {
                        crate::spreadsheet::cell_values::display(v, &table.columns[*ci].spec, chrono_tz::Tz::UTC)
                    }),
                    reason: crate::spreadsheet::cell_values::Reason::AlreadyExists,
                })
                .collect();
            return Ok(SaveResult::Refused(problems));
        }
        Err(e) => return Err(e),
    }
    let changed: serde_json::Map<String, serde_json::Value> = changes
        .iter()
        .map(|(ci, v)| {
            let column = &table.columns[*ci];
            (
                column.id.to_string(),
                json!({ "from": before.values.get(*ci).cloned().flatten(), "to": v }),
            )
        })
        .collect();
    record_changes::ActiveModel {
        table_id: Set(table.table.id),
        record_id: Set(id),
        version: Set(i64::from(before.version) + 1),
        changed_by: Set(note.actor),
        kind: Set("updated".into()),
        changes: Set(serde_json::Value::Object(changed)),
        note: Set(note.note.clone()),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(SaveResult::Saved { id })
}

/// "<column>: was changed by someone else meanwhile" on the first column
/// the update would change.
fn changed_meanwhile(table: &TableDef, changes: &[(usize, Option<Value>)]) -> Problem {
    Problem {
        column: changes.first().map_or_else(String::new, |(ci, _)| table.columns[*ci].name.clone()),
        value: None,
        reason: crate::spreadsheet::cell_values::Reason::ChangedMeanwhile,
    }
}

/// Removes one record, writing its values to the history. A foreign key
/// (another row links to it) fails the caller's transaction with 23503.
async fn remove_row(
    db: &DatabaseTransaction,
    table: &TableDef,
    id: i64,
    note: &SaveNote,
) -> Result<SaveResult, DbErr> {
    let Some(before) = list_by_ids(db, table, &[id]).await?.0.pop() else {
        return Ok(SaveResult::Saved { id });
    };
    let delete = Query::delete()
        .from_table(table_ref(table.table.id))
        .and_where(Expr::col(Alias::new("id")).eq(id))
        .to_owned();
    db.execute(&delete).await?;
    let old: serde_json::Map<String, serde_json::Value> = table
        .columns
        .iter()
        .zip(&before.values)
        .filter_map(|(c, v)| v.as_ref().map(|v| (c.id.to_string(), json!(v))))
        .collect();
    record_changes::ActiveModel {
        table_id: Set(table.table.id),
        record_id: Set(id),
        version: Set(i64::from(before.version) + 1),
        changed_by: Set(note.actor),
        kind: Set("removed".into()),
        changes: Set(serde_json::Value::Object(old)),
        note: Set(note.note.clone()),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(SaveResult::Saved { id })
}

/// Whether an error is Postgres' foreign key violation (23503).
#[must_use]
pub fn is_link_violation(e: &DbErr) -> bool {
    matches!(e.sql_err(), Some(sea_orm::SqlErr::ForeignKeyConstraintViolation(_)))
}

/// A table's records by the comparable form of one column (the match
/// column), among the values given.
pub struct DbRecords {
    by_key: HashMap<String, StoredRecord>,
}

impl Records for DbRecords {
    fn find(&self, key: &str) -> Option<Matched<'_>> {
        self.by_key.get(key).map(|r| Matched {
            id: r.id,
            version: r.version,
            values: &r.values,
        })
    }
}

/// Loads the records whose match column holds one of the values.
///
/// # Errors
/// On a database error.
pub async fn records_by<C: ConnectionTrait>(
    db: &C,
    table: &TableDef,
    column: usize,
    values: &[&Value],
) -> Result<DbRecords, DbErr> {
    let Some(info) = table.columns.get(column) else {
        return Ok(DbRecords { by_key: HashMap::new() });
    };
    if values.is_empty() {
        return Ok(DbRecords { by_key: HashMap::new() });
    }
    let (target, wanted): (Alias, Vec<SimpleExpr>) = if info.has_key_text() {
        (key_column(info.id), values.iter().map(|v| key_text(Some(v)).into()).collect())
    } else {
        (value_column(info.id), values.iter().map(|v| bind(Some(v), info.spec.kind).into()).collect())
    };
    let mut select = Query::select();
    select
        .column(Alias::new("id"))
        .column(Alias::new("version"))
        .from(table_ref(table.table.id))
        .and_where(Expr::col(target).is_in(wanted));
    for c in &table.columns {
        select.column(value_column(c.id));
    }
    let rows = db.query_all(&select).await?;
    let by_key = rows
        .iter()
        .filter_map(|row| {
            let record = StoredRecord {
                id: row.try_get_by_index::<i64>(0).unwrap_or_default(),
                version: row.try_get_by_index::<i32>(1).unwrap_or_default(),
                values: table
                    .columns
                    .iter()
                    .enumerate()
                    .map(|(i, c)| read_value(row, i + 2, c.spec.kind))
                    .collect(),
            };
            let key = record.values.get(column).cloned().flatten().map(|v| key_of(&v))?;
            Some((key, record))
        })
        .collect();
    Ok(DbRecords { by_key })
}

/// Whether an error is Postgres' unique violation (23505).
#[must_use]
pub fn is_unique_violation(e: &DbErr) -> bool {
    matches!(
        e.sql_err(),
        Some(sea_orm::SqlErr::UniqueConstraintViolation(_))
    )
}

/// One stored record, read back typed.
#[derive(Clone, Debug)]
pub struct StoredRecord {
    pub id: i64,
    pub version: i32,
    /// Aligned with `TableDef::columns`.
    pub values: Vec<Option<Value>>,
}

fn read_value(row: &sea_orm::QueryResult, idx: usize, kind: ColumnType) -> Option<Value> {
    match kind {
        ColumnType::WholeNumber => row
            .try_get_by_index::<Option<i64>>(idx)
            .ok()
            .flatten()
            .map(Value::Whole),
        // A link reads back as the record it points at.
        ColumnType::Link => row
            .try_get_by_index::<Option<i64>>(idx)
            .ok()
            .flatten()
            .map(Value::Link),
        ColumnType::Number | ColumnType::Currency | ColumnType::Percent => row
            .try_get_by_index::<Option<bigdecimal::BigDecimal>>(idx)
            .ok()
            .flatten()
            .map(Value::Decimal),
        ColumnType::YesNo => row
            .try_get_by_index::<Option<bool>>(idx)
            .ok()
            .flatten()
            .map(Value::YesNo),
        ColumnType::Date => row
            .try_get_by_index::<Option<chrono::NaiveDate>>(idx)
            .ok()
            .flatten()
            .map(Value::Date),
        ColumnType::DateTime => row
            .try_get_by_index::<Option<chrono::DateTime<chrono::Utc>>>(idx)
            .ok()
            .flatten()
            .map(Value::Instant),
        ColumnType::MultipleChoice => row
            .try_get_by_index::<Option<Vec<String>>>(idx)
            .ok()
            .flatten()
            .map(Value::Choices),
        _ => row
            .try_get_by_index::<Option<String>>(idx)
            .ok()
            .flatten()
            .map(Value::Text),
    }
}

/// A page of a table's records, oldest first, and the total count.
///
/// # Errors
/// On a database error.
pub async fn list<C: ConnectionTrait>(
    db: &C,
    table: &TableDef,
    offset: u64,
    limit: u64,
) -> Result<(Vec<StoredRecord>, u64), DbErr> {
    let mut select = Query::select();
    select
        .column(Alias::new("id"))
        .column(Alias::new("version"))
        .from(table_ref(table.table.id))
        .order_by(Alias::new("id"), sea_orm::Order::Asc)
        .offset(offset)
        .limit(limit);
    for column in &table.columns {
        select.column(value_column(column.id));
    }
    let rows = db.query_all(&select).await?;
    let records = rows
        .iter()
        .map(|row| StoredRecord {
            id: row.try_get_by_index::<i64>(0).unwrap_or_default(),
            version: row.try_get_by_index::<i32>(1).unwrap_or_default(),
            values: table
                .columns
                .iter()
                .enumerate()
                .map(|(i, c)| read_value(row, i + 2, c.spec.kind))
                .collect(),
        })
        .collect();
    let count_query = Query::select()
        .expr(Expr::col(Alias::new("id")).count())
        .from(table_ref(table.table.id))
        .to_owned();
    let total = db
        .query_one(&count_query)
        .await?
        .and_then(|r| r.try_get_by_index::<i64>(0).ok())
        .unwrap_or(0);
    Ok((records, u64::try_from(total).unwrap_or(0)))
}

/// How records of a table show (display column, else key), by id: used to
/// show links.
///
/// # Errors
/// On a database error.
pub async fn labels<C: ConnectionTrait>(
    db: &C,
    table: &TableDef,
    ids: &[i64],
) -> Result<HashMap<i64, String>, DbErr> {
    let Some(column) = table
        .display_column()
        .or_else(|| table.columns.iter().find(|c| c.key))
    else {
        return Ok(ids.iter().map(|id| (*id, format!("#{id}"))).collect());
    };
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let (rows, _) = list_by_ids(db, table, ids).await?;
    let index = table
        .columns
        .iter()
        .position(|c| c.id == column.id)
        .unwrap_or(0);
    Ok(rows
        .into_iter()
        .map(|r| {
            let shown = r.values[index]
                .as_ref()
                .map(|v| {
                    crate::spreadsheet::cell_values::display(v, &column.spec, chrono_tz::Tz::UTC)
                })
                .unwrap_or_default();
            (r.id, shown)
        })
        .collect())
}

/// Records by id, read back typed.
///
/// # Errors
/// On a database error.
pub async fn find_by_ids<C: ConnectionTrait>(db: &C, table: &TableDef, ids: &[i64]) -> Result<Vec<StoredRecord>, DbErr> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    Ok(list_by_ids(db, table, ids).await?.0)
}

async fn list_by_ids<C: ConnectionTrait>(
    db: &C,
    table: &TableDef,
    ids: &[i64],
) -> Result<(Vec<StoredRecord>, u64), DbErr> {
    let mut select = Query::select();
    select
        .column(Alias::new("id"))
        .column(Alias::new("version"))
        .from(table_ref(table.table.id))
        .and_where(Expr::col(Alias::new("id")).is_in(ids.iter().copied()));
    for column in &table.columns {
        select.column(value_column(column.id));
    }
    let rows = db.query_all(&select).await?;
    let records: Vec<StoredRecord> = rows
        .iter()
        .map(|row| StoredRecord {
            id: row.try_get_by_index::<i64>(0).unwrap_or_default(),
            version: row.try_get_by_index::<i32>(1).unwrap_or_default(),
            values: table
                .columns
                .iter()
                .enumerate()
                .map(|(i, c)| read_value(row, i + 2, c.spec.kind))
                .collect(),
        })
        .collect();
    let n = records.len() as u64;
    Ok((records, n))
}
