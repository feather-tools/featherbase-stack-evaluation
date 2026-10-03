//! Starting and running an import.
//!
//! `start` records the import line (status queued) with every choice, in one
//! short transaction, and only after it commits enqueues the job. `run` is
//! the job: it claims the line under a session advisory lock (proof of
//! life), parses the stored file, then in one transaction takes the
//! destination's lock, re-checks rights, plans (reads only), creates the
//! table late, writes in batches through `records::save`, and marks the line
//! done. Any failure rolls everything back and the line says why.
//! `line_status` is the one place a stored line becomes what people see.

use std::{path::PathBuf, sync::Arc};

use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{
    sqlx::{self, Connection as _},
    ActiveValue::Set,
    ColumnTrait, ConnectionTrait, DatabaseBackend, EntityTrait, QueryFilter, QueryOrder, Statement,
    TransactionTrait,
};
use serde_json::json;

use super::{
    plan::{self, count, Chosen, ColumnPlan, NoExistingValues},
    review, sheets,
    suggest::Suggestion,
};
use crate::{
    dtos::imports::{ImportLineView, StartRequest},
    models::{
        _entities::{added_records, import_columns, import_progresses, imports, modules, users},
        access::Access,
        records::{self, RowWrite, SaveNote, SaveResult},
        table_design::{self, CreateProblem, NewColumn},
    },
    spreadsheet::{
        cell_values::{defaults, ColumnSpec, ColumnType, Decimals, ReadingChoices},
        formats::{Currency, DateOrder, TimePrecision},
    },
    workers::import::{Worker as ImportWorker, WorkerArgs},
};

/// Advisory-lock namespaces (two-key form), in lock order.
pub const LOCK_IMPORT: i32 = 1;
pub const LOCK_TABLE: i32 = 2;
pub const LOCK_NEW_TABLE_NAME: i32 = 3;

/// Rows written per batch; progress is reported after each.
pub const BATCH: usize = 1_000;

pub const STOPPED_BY_CRASH: &str = "The server stopped during the import. Nothing was saved.";

fn as_i32(id: i64) -> i32 {
    i32::try_from(id).unwrap_or(i32::MAX)
}

/// Records the import and enqueues it. Refuses only what can't be done.
///
/// # Errors
/// 400 with the reason when the import can't start.
pub async fn start(
    ctx: &AppContext,
    user: &users::Model,
    access: &Access,
    req: &StartRequest,
) -> Result<imports::Model> {
    let (resolved, _) =
        review::resolve(ctx, user, access, &req.upload, &req.choices, &req.browser).await?;
    let taken =
        table_design::find_by_name(&ctx.db, resolved.module.id, &resolved.table_name).await?;
    let name_problem = taken.map(|t| {
        format!(
            "{} already has a table called {}.",
            resolved.module.name, t.name
        )
    });
    if let Some(reason) = review::blocking(&resolved, name_problem.as_ref(), access).first() {
        return Err(Error::BadRequest(reason.clone()));
    }
    let total = review::rows_below_header(&resolved.sheet, resolved.header_row);

    let txn = ctx.db.begin().await?;
    let line = imports::ActiveModel {
        destination: Set("new".into()),
        module_id: Set(Some(resolved.module.id)),
        table_name: Set(resolved.table_name.clone()),
        created_table: Set(true),
        original_key: Set(String::new()),
        file_name: Set(resolved.upload.file_name.clone()),
        sheet: Set(Some(resolved.sheet_name.clone())),
        header_row: Set(resolved.header_row.map(i64::from)),
        mode: Set(Some("add".into())),
        status: Set("queued".into()),
        created_by: Set(user.id),
        previewed_to_fix_rows: Set(json!(req.previewed_to_fix_rows)),
        total_rows: Set(i64::try_from(total).unwrap_or(i64::MAX)),
        ..Default::default()
    }
    .insert(&txn)
    .await?;
    for c in &resolved.columns {
        store_column(&txn, line.id, c).await?;
    }
    let key = format!("imports/{}/original", line.id);
    ctx.storage
        .copy(
            &PathBuf::from(&resolved.upload.storage_key),
            &PathBuf::from(&key),
        )
        .await?;
    let mut active: imports::ActiveModel = line.into();
    active.original_key = Set(key);
    let line = active.update(&txn).await?;
    import_progresses::ActiveModel {
        import_id: Set(line.id),
        done_rows: Set(0),
        total_rows: Set(line.total_rows),
        ..Default::default()
    }
    .insert(&txn)
    .await?;
    txn.commit().await?;

    // Only now can the job (which may run inline in tests) see the line.
    ImportWorker::perform_later(ctx, WorkerArgs { import_id: line.id }).await?;
    Ok(imports::Entity::find_by_id(line.id)
        .one(&ctx.db)
        .await?
        .unwrap_or(line))
}

fn text_of<T: serde::Serialize>(v: &T) -> Option<String> {
    serde_json::to_value(v)
        .ok()
        .and_then(|v| v.as_str().map(ToString::to_string))
}

async fn store_column<C: ConnectionTrait>(db: &C, import_id: i64, c: &ColumnPlan) -> Result<()> {
    import_columns::ActiveModel {
        import_id: Set(import_id),
        position: Set(i64::from(c.position)),
        header: Set(c.header.clone()),
        action: Set(if c.skipped { "skipped" } else { "added" }.into()),
        name: Set(Some(c.name.clone())),
        col_type: Set(Some(c.spec.kind.label().to_string())),
        required: Set(c.required),
        is_unique: Set(c.unique),
        is_key: Set(c.key),
        is_display: Set(c.display),
        decimal_places: Set(match c.spec.decimals {
            Decimals::General => None,
            Decimals::Places(p) => Some(i64::from(p)),
        }),
        currency: Set(c.spec.currency.map(|c| c.symbol().to_string())),
        date_order: Set(Some(c.reading.text_date_order.label().to_string())),
        time_zone: Set(Some(c.reading.time_zone.name().to_string())),
        time_shown_to: Set(text_of(&c.spec.time_shown_to)),
        phone_country: Set(Some(c.reading.country.clone())),
        kept_as_written: Set(json!({ "spaces": c.reading.keep_spaces })),
        options: Set(Some(json!({ "date_display": c.spec.date_display.label() }))),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(())
}

fn read_enum<T: serde::de::DeserializeOwned>(s: Option<&str>) -> Option<T> {
    s.and_then(|s| serde_json::from_value(json!(s)).ok())
}

/// The stored choices, back as column plans (nothing re-defaulted).
fn plans_from(rows: &[import_columns::Model]) -> Vec<ColumnPlan> {
    rows.iter()
        .map(|r| {
            let kind = r
                .col_type
                .as_deref()
                .and_then(ColumnType::from_label)
                .unwrap_or(ColumnType::Text);
            let date_display = r
                .options
                .as_ref()
                .and_then(|o| o.get("date_display"))
                .and_then(|v| v.as_str())
                .and_then(|s| read_enum(Some(s)))
                .unwrap_or(DateOrder::DayMonth);
            let spec = ColumnSpec {
                kind,
                decimals: r
                    .decimal_places
                    .and_then(|d| u32::try_from(d).ok())
                    .map_or(Decimals::General, Decimals::Places),
                currency: r.currency.as_deref().and_then(Currency::from_marker),
                date_display,
                time_shown_to: read_enum(r.time_shown_to.as_deref())
                    .unwrap_or(TimePrecision::Minutes),
            };
            let country = r.phone_country.clone().unwrap_or_else(|| "IN".into());
            ColumnPlan {
                position: u32::try_from(r.position).unwrap_or(u32::MAX),
                header: r.header.clone(),
                name: r.name.clone().unwrap_or_else(|| r.header.clone()),
                name_note: None,
                skipped: r.action == "skipped",
                reading: ReadingChoices {
                    time_zone: r
                        .time_zone
                        .as_deref()
                        .and_then(|z| z.parse().ok())
                        .unwrap_or(chrono_tz::Tz::UTC),
                    text_date_order: read_enum(r.date_order.as_deref())
                        .unwrap_or(DateOrder::DayMonth),
                    keep_spaces: r
                        .kept_as_written
                        .get("spaces")
                        .and_then(serde_json::Value::as_bool)
                        .unwrap_or(false),
                    country: country.clone(),
                },
                required: r.required,
                unique: r.is_unique,
                key: r.is_key,
                display: r.is_display,
                suggestion: Suggestion {
                    kind,
                    reason: String::new(),
                },
                defaults: defaults::infer(std::iter::empty(), kind, &country),
                chosen: Chosen::default(),
                spec,
            }
        })
        .collect()
}

/// Why a run stopped: shown on the line.
#[derive(Debug)]
struct Stop(String);

impl From<DbErr> for Stop {
    fn from(e: DbErr) -> Self {
        Self(format!("The import stopped: {e}"))
    }
}

impl From<ModelError> for Stop {
    fn from(e: ModelError) -> Self {
        Self(format!("The import stopped: {e}"))
    }
}

impl From<Error> for Stop {
    fn from(e: Error) -> Self {
        Self(match e {
            Error::BadRequest(m) => m,
            other => format!("The import stopped: {other}"),
        })
    }
}

async fn lock_connection(ctx: &AppContext) -> Result<sqlx::pool::PoolConnection<sqlx::Postgres>> {
    Ok(ctx.db.get_postgres_connection_pool().acquire().await?)
}

async fn set_status(
    db: &DatabaseConnection,
    import_id: i64,
    status: &str,
    from: &[&str],
    reason: Option<&str>,
) -> Result<bool> {
    let from: Vec<String> = from.iter().map(|s| format!("'{s}'")).collect();
    let res = db
        .execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            format!(
                "UPDATE imports SET status = $1, stopped_because = COALESCE($2, stopped_because), updated_at = now() WHERE id = $3 AND status IN ({})",
                from.join(",")
            ),
            [status.into(), reason.map(ToString::to_string).into(), import_id.into()],
        ))
        .await?;
    Ok(res.rows_affected() > 0)
}

/// The job: runs one import to the end, or leaves nothing and says why.
///
/// # Errors
/// Only when the line can't even be read; any other failure is recorded on
/// the line as Interrupted.
pub async fn run(ctx: &AppContext, import_id: i64) -> Result<()> {
    // Proof of life: a session lock on a dedicated connection, held until
    // after the final status write. A crash drops it with the connection.
    let mut conn = lock_connection(ctx).await?;
    sqlx::query("SELECT pg_advisory_lock($1, $2)")
        .bind(LOCK_IMPORT)
        .bind(as_i32(import_id))
        .execute(&mut *conn)
        .await?;
    let claimed = ctx
        .db
        .execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "UPDATE imports SET claimed_at = now() WHERE id = $1 AND status = 'queued'",
            [import_id.into()],
        ))
        .await?
        .rows_affected()
        > 0;
    if claimed {
        if let Err(Stop(reason)) = run_claimed(ctx, import_id).await {
            tracing::warn!(import_id, reason, "import interrupted");
            set_status(
                &ctx.db,
                import_id,
                "interrupted",
                &["queued", "importing"],
                Some(&reason),
            )
            .await?;
        }
    }
    // Closing the connection releases the session lock for certain.
    conn.detach().close().await.ok();
    Ok(())
}

async fn run_claimed(ctx: &AppContext, import_id: i64) -> std::result::Result<(), Stop> {
    let line = imports::Entity::find_by_id(import_id)
        .one(&ctx.db)
        .await?
        .ok_or_else(|| Stop("The import line is gone.".into()))?;
    let column_rows = import_columns::Entity::find()
        .filter(import_columns::Column::ImportId.eq(import_id))
        .order_by_asc(import_columns::Column::Position)
        .all(&ctx.db)
        .await?;
    let user = users::Entity::find_by_id(line.created_by)
        .one(&ctx.db)
        .await?
        .ok_or_else(|| Stop("The person who started the import is gone.".into()))?;
    let module = modules::Entity::find_by_id(line.module_id.unwrap_or_default())
        .one(&ctx.db)
        .await?
        .ok_or_else(|| Stop("The module is gone.".into()))?;

    // Parse outside any transaction.
    let bytes: Vec<u8> = ctx
        .storage
        .download(&PathBuf::from(&line.original_key))
        .await
        .map_err(|e| Stop(format!("The original file couldn't be read: {e}")))?;
    let sheet = sheets::read_sheet(
        &line.file_name,
        Arc::new(bytes),
        line.sheet.as_deref().unwrap_or_default(),
    )
    .await?;
    let header_row = line.header_row.and_then(|h| u32::try_from(h).ok());
    let columns = plans_from(&column_rows);

    let txn = ctx.db.begin().await?;
    // Destination lock: a new table's module and name.
    txn.execute_raw(Statement::from_sql_and_values(
        DatabaseBackend::Postgres,
        "SELECT pg_advisory_xact_lock($1, hashtext($2))",
        [
            LOCK_NEW_TABLE_NAME.into(),
            format!("{}:{}", module.id, line.table_name.to_lowercase()).into(),
        ],
    ))
    .await?;
    set_status(&ctx.db, import_id, "importing", &["queued"], None).await?;

    let access = Access::load(&txn, &user).await?;
    if !access.can_create_tables(module.id) {
        return Err(Stop(format!(
            "You can no longer create tables in {}.",
            module.name
        )));
    }

    // Plan: reads only.
    let resolved_columns = columns.clone();
    let sheet_for_plan = sheet.clone();
    let analysis = tokio::task::spawn_blocking(move || {
        plan::analyse(
            &sheet_for_plan,
            header_row,
            &resolved_columns,
            &NoExistingValues,
            chrono_tz::Tz::UTC,
        )
    })
    .await
    .map_err(|e| Stop(e.to_string()))?;

    // DDL, late, with a bounded lock wait.
    txn.execute_unprepared("SET LOCAL lock_timeout = '30s'")
        .await?;
    let kept: Vec<&ColumnPlan> = columns.iter().filter(|c| !c.skipped).collect();
    let new_columns: Vec<NewColumn> = kept
        .iter()
        .map(|c| NewColumn {
            name: c.name.clone(),
            spec: c.spec.clone(),
            required: c.required,
            unique: c.unique,
            key: c.key,
            display: c.display,
        })
        .collect();
    let table = match table_design::create_table(
        &txn,
        user.id,
        module.id,
        &module.name,
        &line.table_name,
        &new_columns,
    )
    .await
    {
        Ok(t) => t,
        Err(CreateProblem::NameTaken {
            module_name,
            table_name,
            ..
        }) => {
            return Err(Stop(format!(
                "{module_name} already has a table called {table_name}."
            )))
        }
        Err(CreateProblem::Db(e)) => return Err(e.into()),
    };
    txn.execute_unprepared("SET LOCAL lock_timeout = 0").await?;

    // Batches.
    let kept_index: Vec<usize> = columns
        .iter()
        .enumerate()
        .filter(|(_, c)| !c.skipped)
        .map(|(i, _)| i)
        .collect();
    let fail_after = ctx
        .config
        .settings
        .as_ref()
        .and_then(|s| s.get("imports"))
        .and_then(|s| s.get("fail_after_row"))
        .and_then(serde_json::Value::as_u64);
    let note = SaveNote {
        actor: user.id,
        note: Some(format!("imported from {}", line.file_name)),
    };
    let mut added = 0i64;
    let mut sent_to_fix = 0i64;
    let mut done = 0usize;
    for chunk in analysis.rows.chunks(BATCH) {
        let mut writes = Vec::new();
        for row in chunk {
            if row.fits() {
                writes.push(RowWrite::Add(
                    kept_index.iter().map(|i| row.values[*i].clone()).collect(),
                ));
            } else {
                sent_to_fix += 1;
            }
        }
        let results = records::save(&txn, &table, &writes, &note).await?;
        let mut ids = Vec::new();
        for r in results {
            match r {
                SaveResult::Saved { id } => {
                    added += 1;
                    ids.push(id);
                }
                SaveResult::Refused(_) => sent_to_fix += 1,
            }
        }
        if !ids.is_empty() {
            added_records::Entity::insert_many(ids.into_iter().map(|id| {
                added_records::ActiveModel {
                    import_id: Set(import_id),
                    record_id: Set(id),
                    ..Default::default()
                }
            }))
            .exec(&txn)
            .await?;
        }
        done += chunk.len();
        if let Some(n) = fail_after {
            if done as u64 >= n {
                return Err(Stop(format!("A test stopped the import after row {done}.")));
            }
        }
        ctx.db
            .execute_raw(Statement::from_sql_and_values(
                DatabaseBackend::Postgres,
                "UPDATE import_progresses SET done_rows = $1, updated_at = now() WHERE import_id = $2",
                [i64::try_from(done).unwrap_or(i64::MAX).into(), import_id.into()],
            ))
            .await?;
    }
    if sent_to_fix > 0 {
        return Err(Stop(
            "Some rows don't fit, and Rows to fix isn't built yet in this version.".into(),
        ));
    }

    // Finish inside the transaction, so "done" and the rows commit together.
    let finished = txn
        .execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "UPDATE imports SET status = 'done', table_id = $1, added = $2, sent_to_fix = $3, updated_at = now() WHERE id = $4 AND status = 'importing'",
            [table.table.id.into(), added.into(), sent_to_fix.into(), import_id.into()],
        ))
        .await?
        .rows_affected();
    if finished == 0 {
        return Err(Stop("The import line changed while it ran.".into()));
    }
    txn.commit().await?;
    Ok(())
}

/// The one function that turns a stored line into what people see. A line
/// claimed by a worker whose session lock is free has lost its worker: it
/// becomes Interrupted.
///
/// # Errors
/// On a database error.
pub async fn line_status(ctx: &AppContext, line: imports::Model) -> Result<imports::Model> {
    if !matches!(line.status.as_str(), "queued" | "importing") || line.claimed_at.is_none() {
        return Ok(line);
    }
    let mut conn = lock_connection(ctx).await?;
    let free: bool = sqlx::query_scalar("SELECT pg_try_advisory_lock($1, $2)")
        .bind(LOCK_IMPORT)
        .bind(as_i32(line.id))
        .fetch_one(&mut *conn)
        .await?;
    if free {
        sqlx::query("SELECT pg_advisory_unlock($1, $2)")
            .bind(LOCK_IMPORT)
            .bind(as_i32(line.id))
            .execute(&mut *conn)
            .await?;
        set_status(
            &ctx.db,
            line.id,
            "interrupted",
            &["queued", "importing"],
            Some(STOPPED_BY_CRASH),
        )
        .await?;
    }
    drop(conn);
    Ok(imports::Entity::find_by_id(line.id)
        .one(&ctx.db)
        .await?
        .unwrap_or(line))
}

/// A line as people see it.
///
/// # Errors
/// On a database error.
pub async fn line_view(
    ctx: &AppContext,
    line: imports::Model,
    viewer: chrono_tz::Tz,
) -> Result<ImportLineView> {
    let line = line_status(ctx, line).await?;
    let who = users::Entity::find_by_id(line.created_by)
        .one(&ctx.db)
        .await?
        .map_or_else(String::new, |u| u.name);
    let progress = import_progresses::Entity::find()
        .filter(import_progresses::Column::ImportId.eq(line.id))
        .one(&ctx.db)
        .await?;
    let to_u32 = |n: i64| u32::try_from(n).unwrap_or(0);
    let progress_text = match line.status.as_str() {
        "queued" => Some("Queued".to_string()),
        "importing" => progress.map(|p| {
            format!(
                "{} of {} imported",
                count(to_u32(p.done_rows)),
                count(to_u32(p.total_rows))
            )
        }),
        _ => None,
    };
    let mut parts = Vec::new();
    if line.added > 0 {
        parts.push(format!("{} added", count(to_u32(line.added))));
    }
    if line.sent_to_fix > 0 {
        parts.push(format!(
            "{} sent to Rows to fix",
            count(to_u32(line.sent_to_fix))
        ));
    }
    Ok(ImportLineView {
        id: line.id,
        file_name: line.file_name.clone(),
        table_name: line.table_name.clone(),
        table_id: line.table_id,
        status: line.status.clone(),
        stopped_because: line.stopped_because.clone(),
        progress_text,
        added: to_u32(line.added),
        updated: to_u32(line.updated),
        unchanged: to_u32(line.unchanged),
        sent_to_fix: to_u32(line.sent_to_fix),
        summary: parts.join(" · "),
        who,
        when: when_text(line.created_at.with_timezone(&Utc), viewer),
        can_run_again: line.status == "interrupted",
        finished: matches!(line.status.as_str(), "done" | "interrupted" | "undone"),
    })
}

/// "1 Oct 10:42", with the year when it isn't the current one.
#[must_use]
pub fn when_text(at: chrono::DateTime<Utc>, viewer: chrono_tz::Tz) -> String {
    let local = at.with_timezone(&viewer);
    let now = Utc::now().with_timezone(&viewer);
    if chrono::Datelike::year(&local) == chrono::Datelike::year(&now) {
        local.format("%-d %b %H:%M").to_string()
    } else {
        local.format("%-d %b %Y %H:%M").to_string()
    }
}
