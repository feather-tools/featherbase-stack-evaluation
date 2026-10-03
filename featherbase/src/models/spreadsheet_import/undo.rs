//! Undo an import: the person who ran it, the table's owner or an admin.
//! An import that created a table sends the table, with its Rows to fix, to
//! the trash; one into an existing table removes the rows it added
//! (including rows added later from its Rows to fix) and discards its open
//! waiting rows. Rows it updated and columns it added stay. An undo that
//! would leave other rows linking to rows it removes, or to a table it
//! trashes, is refused, naming them (V14).
//!
//! Lock order (design 6.1, review item 18): the table's lock shared, tried
//! (refused while an import runs), the `tables` row, the `imports` row
//! FOR UPDATE, its open rows to fix, then the records. A fix locks the
//! `imports` row FOR SHARE before its row, so no fixed record survives.

use std::collections::HashMap;

use loco_rs::prelude::*;
use sea_orm::{
    ActiveValue::Set, ColumnTrait, ConnectionTrait, DatabaseBackend, EntityTrait, QueryFilter, QuerySelect,
    Statement,
};

use super::plan::count;
use crate::{
    dtos::imports::UndoView,
    models::{
        _entities::{added_records, columns, imports, rows_to_fix, tables, users},
        access::{Access, Right},
        records::{self, RowWrite, SaveNote},
        table_design::{self, TableDef},
    },
    spreadsheet::cell_values::ColumnType,
};

fn forbidden() -> Error {
    Error::CustomError(
        axum::http::StatusCode::FORBIDDEN,
        loco_rs::controller::ErrorDetail::new("forbidden", "You don't have the right to do that."),
    )
}

fn conflict(msg: String) -> Error {
    Error::CustomError(axum::http::StatusCode::CONFLICT, loco_rs::controller::ErrorDetail::new("conflict", msg))
}

fn rows(n: u64) -> String {
    if n == 1 {
        "1 row".into()
    } else {
        format!("{} rows", count(u32::try_from(n).unwrap_or(u32::MAX)))
    }
}

/// The line, its table, and whether I may undo it.
async fn load(ctx: &AppContext, access: &Access, id: i64) -> Result<(imports::Model, tables::Model)> {
    let line = imports::Entity::find_by_id(id).one(&ctx.db).await?.ok_or(Error::NotFound)?;
    let table = match line.table_id {
        Some(t) => tables::Entity::find_by_id(t).one(&ctx.db).await?,
        None => None,
    }
    .ok_or(Error::NotFound)?;
    let mine = line.created_by == access.user_id;
    if !(mine || access.can(table.id, Right::View)) {
        return Err(Error::NotFound);
    }
    if !(mine || access.can(table.id, Right::Own) || access.is_admin()) {
        return Err(forbidden());
    }
    if line.status != "done" {
        return Err(conflict("Only a finished import can be undone.".into()));
    }
    Ok((line, table))
}

/// The records this import added that are still there.
async fn added_ids<C: ConnectionTrait>(db: &C, table: &TableDef, import_id: i64) -> Result<Vec<i64>> {
    let marked: Vec<i64> = added_records::Entity::find()
        .select_only()
        .column(added_records::Column::RecordId)
        .filter(added_records::Column::ImportId.eq(import_id))
        .into_tuple()
        .all(db)
        .await?;
    if marked.is_empty() {
        return Ok(marked);
    }
    let list = marked.iter().map(ToString::to_string).collect::<Vec<_>>().join(",");
    let rows = db
        .query_all_raw(Statement::from_string(
            DatabaseBackend::Postgres,
            format!("SELECT id FROM {} WHERE id IN ({list})", table_sql(table.table.id)),
        ))
        .await?;
    Ok(rows.iter().filter_map(|r| r.try_get_by_index::<i64>(0).ok()).collect())
}

fn table_sql(table_id: i64) -> String {
    format!("{}.t_{table_id}", table_design::DATA_SCHEMA)
}

/// "<n> rows of <table> link to rows this import added.", counting every
/// other table (trashed ones too) whose link columns point at those rows
/// (all of the table's rows when the import created it).
async fn links_refusal<C: ConnectionTrait>(
    db: &C,
    table_id: i64,
    ids: Option<&[i64]>,
) -> Result<Option<String>> {
    let linking = columns::Entity::find()
        .filter(columns::Column::LinkToTableId.eq(table_id))
        .filter(columns::Column::ColType.eq(ColumnType::Link.label()))
        .filter(columns::Column::TableId.ne(table_id))
        .all(db)
        .await?;
    let mut per_table: Vec<(String, u64)> = Vec::new();
    for column in linking {
        let target = format!("c_{}", column.id);
        let condition = match ids {
            Some([]) => continue,
            Some(ids) => format!(
                "{target} IN ({})",
                ids.iter().map(ToString::to_string).collect::<Vec<_>>().join(",")
            ),
            None => format!("{target} IS NOT NULL"),
        };
        let n = db
            .query_one_raw(Statement::from_string(
                DatabaseBackend::Postgres,
                format!("SELECT count(*) FROM {} WHERE {condition}", table_sql(column.table_id)),
            ))
            .await?
            .and_then(|r| r.try_get_by_index::<i64>(0).ok())
            .unwrap_or(0);
        if n > 0 {
            let name = tables::Entity::find_by_id(column.table_id)
                .one(db)
                .await?
                .map(|t| t.name)
                .unwrap_or_default();
            per_table.push((name, u64::try_from(n).unwrap_or(0)));
        }
    }
    per_table.sort();
    Ok(per_table.first().map(|(name, n)| {
        format!(
            "{} of {name} {} to rows this import added.",
            rows(*n),
            if *n == 1 { "links" } else { "link" }
        )
    }))
}

/// "Sam changed 3 rows since.", "Sam and Asha changed 5 rows since.",
/// "Sam, Asha and 1 other changed 7 rows since." (of the n added rows, for
/// an import into an existing table).
async fn changed_since<C: ConnectionTrait>(
    db: &C,
    table_id: i64,
    ids: &[i64],
    added_of: Option<usize>,
) -> Result<Option<String>> {
    if ids.is_empty() {
        return Ok(None);
    }
    let list = ids.iter().map(ToString::to_string).collect::<Vec<_>>().join(",");
    let rows_by = db
        .query_all_raw(Statement::from_string(
            DatabaseBackend::Postgres,
            format!(
                "SELECT changed_by, record_id FROM record_changes WHERE table_id = {table_id} AND kind <> 'added' AND record_id IN ({list})"
            ),
        ))
        .await?;
    let mut by_person: HashMap<i64, std::collections::HashSet<i64>> = HashMap::new();
    let mut all: std::collections::HashSet<i64> = std::collections::HashSet::new();
    for r in &rows_by {
        let (Ok(who), Ok(record)) = (r.try_get_by_index::<i64>(0), r.try_get_by_index::<i64>(1)) else {
            continue;
        };
        by_person.entry(who).or_default().insert(record);
        all.insert(record);
    }
    if all.is_empty() {
        return Ok(None);
    }
    let mut people: Vec<(usize, String)> = Vec::new();
    for (who, records) in by_person {
        let name = users::Entity::find_by_id(who).one(db).await?.map_or_else(|| "Someone".into(), |u| u.name);
        people.push((records.len(), name));
    }
    people.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    let names: Vec<&str> = people.iter().map(|(_, n)| n.as_str()).collect();
    let who = match names.as_slice() {
        [one] => (*one).to_string(),
        [a, b] => format!("{a} and {b}"),
        [a, b, rest @ ..] => format!(
            "{a}, {b} and {} other{}",
            rest.len(),
            if rest.len() == 1 { "" } else { "s" }
        ),
        [] => String::new(),
    };
    let n = all.len() as u64;
    Ok(Some(match added_of {
        Some(m) => format!("{who} changed {} of the {} added {} since.", count(u32::try_from(n).unwrap_or(0)), m, if m == 1 { "row" } else { "rows" }),
        None => format!("{who} changed {} since.", rows(n)),
    }))
}

/// What undoing would do, and whether it is refused.
///
/// # Errors
/// 404 / 403 as for undoing.
pub async fn warning(ctx: &AppContext, access: &Access, id: i64) -> Result<UndoView> {
    let (line, table) = load(ctx, access, id).await?;
    let def = TableDef::load(&ctx.db, table.id).await.map_err(|_| Error::NotFound)?;
    let mut sentences = Vec::new();
    let refused = if line.created_table {
        let n = ctx
            .db
            .query_one_raw(Statement::from_string(
                DatabaseBackend::Postgres,
                format!("SELECT count(*) FROM {}", table_sql(table.id)),
            ))
            .await?
            .and_then(|r| r.try_get_by_index::<i64>(0).ok())
            .unwrap_or(0);
        sentences.push(format!("This removes {} and its {}.", table.name, rows(u64::try_from(n).unwrap_or(0))));
        let all = all_ids(&ctx.db, table.id).await?;
        if let Some(s) = changed_since(&ctx.db, table.id, &all, None).await? {
            sentences.push(s);
        }
        links_refusal(&ctx.db, table.id, None).await?
    } else {
        let ids = added_ids(&ctx.db, &def, line.id).await?;
        if !ids.is_empty() {
            sentences.push(format!(
                "This removes the {} it added.",
                rows(ids.len() as u64)
            ));
            if let Some(s) = changed_since(&ctx.db, table.id, &ids, Some(ids.len())).await? {
                sentences.push(s);
            }
        }
        // The import's own updates and those made later from its Rows to fix.
        use sea_orm::PaginatorTrait;
        let fixed_updates = i64::try_from(
            rows_to_fix::Entity::find()
                .filter(rows_to_fix::Column::ImportId.eq(line.id))
                .filter(rows_to_fix::Column::Status.eq("updated"))
                // Only those that changed their record (V16).
                .filter(rows_to_fix::Column::RecordId.is_not_null())
                .count(&ctx.db)
                .await?,
        )
        .unwrap_or(0);
        let updated = line.updated + fixed_updates;
        if updated > 0 {
            sentences.push(if updated == 1 {
                "1 row was updated; undo can't restore its old values".into()
            } else {
                format!(
                    "{} rows were updated; undo can't restore their old values",
                    count(u32::try_from(updated).unwrap_or(0))
                )
            });
        }
        links_refusal(&ctx.db, table.id, Some(&ids)).await?
    };
    Ok(UndoView { sentences, refused })
}

async fn all_ids<C: ConnectionTrait>(db: &C, table_id: i64) -> Result<Vec<i64>> {
    let rows = db
        .query_all_raw(Statement::from_string(
            DatabaseBackend::Postgres,
            format!("SELECT id FROM {}", table_sql(table_id)),
        ))
        .await?;
    Ok(rows.iter().filter_map(|r| r.try_get_by_index::<i64>(0).ok()).collect())
}

/// Undoes an import.
///
/// # Errors
/// 409 when another table links to its rows, an import into the table is
/// running, or it isn't a finished import; 403 when I may not undo it.
pub async fn undo(ctx: &AppContext, access: &Access, user: &users::Model, id: i64) -> Result<imports::Model> {
    let (_, table) = load(ctx, access, id).await?;
    let txn = table_design::begin_undo(&ctx.db, &table).await?;
    let line = imports::Entity::find_by_id(id)
        .lock_exclusive()
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;
    if line.status != "done" {
        return Err(conflict("Only a finished import can be undone.".into()));
    }
    let waiting = rows_to_fix::Entity::find()
        .filter(rows_to_fix::Column::ImportId.eq(id))
        .filter(rows_to_fix::Column::Status.eq("open"))
        .lock_exclusive()
        .all(&txn)
        .await?;
    let def = TableDef::load(&txn, table.id).await.map_err(|_| Error::NotFound)?;
    if line.created_table {
        if let Some(r) = links_refusal(&txn, table.id, None).await? {
            return Err(conflict(r));
        }
        table_design::trash(&txn, table.id, user.id).await?;
    } else {
        let ids = added_ids(&txn, &def, id).await?;
        if let Some(r) = links_refusal(&txn, table.id, Some(&ids)).await? {
            return Err(conflict(r));
        }
        let writes: Vec<RowWrite> = ids.iter().map(|id| RowWrite::Remove { id: *id }).collect();
        let note = SaveNote {
            actor: user.id,
            note: Some(format!("import of {} undone", line.file_name)),
        };
        if let Err(e) = records::save(&txn, &def, &writes, &note).await {
            if records::is_link_violation(&e) {
                // Someone linked to a row meanwhile: recount and refuse.
                drop(txn);
                let again = links_refusal(&ctx.db, table.id, Some(&ids)).await?;
                return Err(conflict(again.unwrap_or_else(|| "Other rows link to rows this import added.".into())));
            }
            return Err(e.into());
        }
    }
    for row in waiting {
        let mut active: rows_to_fix::ActiveModel = row.clone().into();
        active.status = Set("discarded".into());
        active.discarded_reason = Set(Some("import undone".into()));
        active.version = Set(row.version + 1);
        active.updated_by = Set(Some(user.id));
        sea_orm::ActiveModelTrait::update(active, &txn).await?;
    }
    let mut active: imports::ActiveModel = line.into();
    active.status = Set("undone".into());
    active.undone_at = Set(Some(chrono::Utc::now().into()));
    active.undone_by = Set(Some(user.id));
    let line = sea_orm::ActiveModelTrait::update(active, &txn).await?;
    txn.commit().await?;
    Ok(line)
}
