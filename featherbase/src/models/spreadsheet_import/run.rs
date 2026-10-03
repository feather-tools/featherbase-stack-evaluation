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
    plan::{self, count, ColumnPlan, NoExistingValues},
    review, sheets,
};
use crate::{
    dtos::imports::{ImportLineView, StartRequest},
    models::{
        _entities::{added_records, import_columns, import_progresses, imports, modules, users},
        access::{Access, Right},
        records::{self, RowWrite, SaveNote, SaveResult},
        rows_to_fix,
        table_design::{self, CreateProblem, NewColumn, TableDef},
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
    let existing = resolved.table.as_ref();
    let taken = match existing {
        Some(_) => None,
        None => table_design::find_by_name(&ctx.db, resolved.module.id, &resolved.table_name).await?,
    };
    let name_problem = taken.map(|t| {
        format!(
            "{} already has a table called {}.",
            resolved.module.name, t.name
        )
    });
    // Refused only for what can no longer be done: the table chosen is
    // gone or out of my reach, or a column the preview mapped to is gone.
    if let Some(crate::dtos::imports::DestinationChoice::Existing { table_id }) = &req.choices.destination {
        if existing.is_none_or(|t| t.table.id != *table_id) {
            let chosen = crate::models::_entities::tables::Entity::find_by_id(*table_id).one(&ctx.db).await?;
            return Err(Error::BadRequest(match chosen {
                Some(t) if t.deleted_at.is_some() => format!("{} has been removed; start a new import.", t.name),
                Some(t) => match req.choices.mode.as_deref() {
                    Some("add") => format!("You can no longer add records to {}.", t.name),
                    Some("update") => format!("You can no longer edit records in {}.", t.name),
                    _ => format!("You can no longer add records to {} or edit them.", t.name),
                },
                None => "That table no longer exists; start a new import.".into(),
            }));
        }
    }
    if let Some(reason) = review::blocking(&resolved, name_problem.as_ref(), access).first() {
        return Err(Error::BadRequest(reason.clone()));
    }
    if let Some(table) = existing {
        if let Some(gone) = req.mapped.iter().find(|m| !table.columns.iter().any(|c| c.id == m.column_id)) {
            return Err(Error::BadRequest(format!(
                "{} no longer exists in {}; start a new import.",
                gone.name, table.table.name
            )));
        }
    }
    // A large update starts only once its count is typed (checked here, on
    // the server, against the update count as it is now).
    if existing.is_some() && resolved.mode.mode != plan::Mode::Add {
        let analysis = review::analyse(&ctx.db, &resolved).await?;
        let updates = u32::try_from(
            analysis
                .rows
                .iter()
                .filter(|r| r.fits() && matches!(r.outcome, plan::Outcome::Update { .. }))
                .count(),
        )
        .unwrap_or(u32::MAX);
        if updates > plan::CONFIRM_ABOVE && req.typed_count != Some(updates) {
            return Err(Error::BadRequest(format!(
                "Type {updates} to confirm updating {} rows.",
                count(updates)
            )));
        }
    }
    let total = review::rows_below_header(&resolved.sheet, resolved.header_row);

    let txn = ctx.db.begin().await?;
    let line = imports::ActiveModel {
        destination: Set(if existing.is_some() { "existing" } else { "new" }.into()),
        module_id: Set(Some(existing.map_or(resolved.module.id, |t| t.table.module_id))),
        table_name: Set(existing.map_or_else(|| resolved.table_name.clone(), |t| t.table.name.clone())),
        table_id: Set(existing.map(|t| t.table.id)),
        created_table: Set(existing.is_none()),
        original_key: Set(String::new()),
        file_name: Set(resolved.upload.file_name.clone()),
        sheet: Set(Some(resolved.sheet_name.clone()).filter(|s| !s.is_empty())),
        header_row: Set(resolved.header_row.map(i64::from)),
        mode: Set(Some(resolved.mode.mode.name().into())),
        match_column_id: Set(resolved.mode.match_column),
        status: Set("queued".into()),
        created_by: Set(user.id),
        previewed_to_fix_rows: Set(json!(req.previewed_to_fix_rows)),
        total_rows: Set(i64::try_from(total).unwrap_or(i64::MAX)),
        ..Default::default()
    }
    .insert(&txn)
    .await?;
    for c in &resolved.columns {
        import_columns::Model::store(&txn, line.id, c).await?;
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

/// Run again: a conditional transition from Interrupted to Queued (a double
/// click makes one job), after checking at once that every mapped column
/// is still there.
///
/// # Errors
/// 404 / 403; 400 when a mapped column is gone; 409 when the line isn't
/// interrupted.
pub async fn run_again(ctx: &AppContext, access: &Access, id: i64) -> Result<imports::Model> {
    let line = imports::Entity::find_by_id(id).one(&ctx.db).await?.ok_or(Error::NotFound)?;
    if !(line.created_by == access.user_id || access.is_admin()) {
        return Err(if line.table_id.is_some_and(|t| access.can(t, Right::View)) {
            Error::CustomError(
                axum::http::StatusCode::FORBIDDEN,
                loco_rs::controller::ErrorDetail::new("forbidden", "You don't have the right to do that."),
            )
        } else {
            Error::NotFound
        });
    }
    if let (true, Some(table_id)) = (line.destination == "existing", line.table_id) {
        let rows = import_columns::Entity::find()
            .filter(import_columns::Column::ImportId.eq(id))
            .all(&ctx.db)
            .await?;
        let plans = import_columns::Model::plans(&rows);
        if let Ok(table) = TableDef::load(&ctx.db, table_id).await {
            if let Some(reason) = mapped_column_gone(&table, &plans) {
                return Err(Error::BadRequest(reason));
            }
        }
    }
    let queued = ctx
        .db
        .execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "UPDATE imports SET status = 'queued', claimed_at = NULL, stopped_because = NULL, updated_at = now() WHERE id = $1 AND status = 'interrupted'",
            [id.into()],
        ))
        .await?
        .rows_affected();
    if queued == 0 {
        return Err(Error::CustomError(
            axum::http::StatusCode::CONFLICT,
            loco_rs::controller::ErrorDetail::new("conflict", "This import isn't interrupted, so it can't run again."),
        ));
    }
    ctx.db
        .execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "UPDATE import_progresses SET done_rows = 0, phase = NULL, updated_at = now() WHERE import_id = $1",
            [id.into()],
        ))
        .await?;
    ImportWorker::perform_later(ctx, WorkerArgs { import_id: id }).await?;
    Ok(imports::Entity::find_by_id(id).one(&ctx.db).await?.unwrap_or(line))
}

/// Why a run stopped: shown on the line.
#[derive(Debug)]
struct Stop(String);

const STOPPED_BY_DATABASE: &str =
    "The import stopped because of a database error. Nothing was saved.";

impl From<DbErr> for Stop {
    fn from(e: DbErr) -> Self {
        // The detail goes to the log; the line shows a sentence.
        tracing::error!(error = %e, "import stopped by a database error");
        Self(STOPPED_BY_DATABASE.into())
    }
}

impl From<ModelError> for Stop {
    fn from(e: ModelError) -> Self {
        tracing::error!(error = %e, "import stopped by a model error");
        Self(STOPPED_BY_DATABASE.into())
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

/// A status write of one attempt: it changes the line only while the line
/// is still this attempt's (its `claimed_at`), so a stale worker that wakes
/// up can never overwrite a newer attempt.
async fn set_attempt_status(
    db: &DatabaseConnection,
    import_id: i64,
    attempt: &Attempt,
    status: &str,
    from: &str,
    reason: Option<&str>,
) -> std::result::Result<bool, DbErr> {
    let res = db
        .execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "UPDATE imports SET status = $1, stopped_because = COALESCE($2, stopped_because), updated_at = now() WHERE id = $3 AND status = $4 AND claimed_at = $5",
            [
                status.into(),
                reason.map(ToString::to_string).into(),
                import_id.into(),
                from.into(),
                attempt.0.into(),
            ],
        ))
        .await?;
    Ok(res.rows_affected() > 0)
}

/// One attempt at a line: the `claimed_at` it wrote when it claimed it.
#[derive(Clone, Copy, Debug)]
pub struct Attempt(chrono::DateTime<chrono::FixedOffset>);

/// How long a job may go without a sign of life before Postgres ends its
/// transaction and session (a frozen worker), so its line becomes
/// Interrupted and Run again is offered. IMPORT_STALL_SECONDS overrides it.
fn stall_seconds() -> u64 {
    std::env::var("IMPORT_STALL_SECONDS").ok().and_then(|s| s.parse().ok()).unwrap_or(120)
}

/// How a job waits for a table another import holds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Waiting {
    /// Wait in place (jobs run inside the request, as in tests).
    Block,
    /// Give the worker back and be queued again a moment later.
    GiveWorkerBack,
}

/// Runs an import job to the end, or leaves nothing and says why on the
/// line, waiting for a busy table as given.
///
/// # Errors
/// Only when the line can't even be read.
pub async fn run_with(ctx: &AppContext, import_id: i64, waiting: Waiting) -> Result<()> {
    // Proof of life: a session lock on a dedicated connection, held until
    // after the final status write. A crash drops it with the connection; a
    // frozen worker stops its heartbeat, so Postgres ends the idle session
    // (idle_session_timeout) and frees the lock. The guard closes it on
    // every other way out, panics included.
    let mut conn = lock_connection(ctx).await?;
    sqlx::query("SELECT set_config('idle_session_timeout', $1, false)")
        .bind(format!("{}s", stall_seconds()))
        .execute(&mut *conn)
        .await?;
    sqlx::query("SELECT pg_advisory_lock($1, $2)")
        .bind(LOCK_IMPORT)
        .bind(as_i32(import_id))
        .execute(&mut *conn)
        .await?;
    let guard = SessionLock::new(conn);
    let token: Option<chrono::DateTime<chrono::FixedOffset>> = ctx
        .db
        .query_one_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "UPDATE imports SET claimed_at = clock_timestamp() WHERE id = $1 AND status = 'queued' RETURNING claimed_at",
            [import_id.into()],
        ))
        .await?
        .and_then(|r| r.try_get_by_index(0).ok());
    if let Some(token) = token {
        let attempt = Attempt(token);
        set_phase(&ctx.db, import_id, "reading").await?;
        match run_claimed(ctx, import_id, attempt, waiting).await {
            Ok(Ran::Done | Ran::Superseded) => {}
            Ok(Ran::WaitsForTable) => {
                // Give the worker back: unclaim, and be queued again shortly.
                ctx.db
                    .execute_raw(Statement::from_sql_and_values(
                        DatabaseBackend::Postgres,
                        "UPDATE imports SET claimed_at = NULL WHERE id = $1 AND status = 'queued' AND claimed_at = $2",
                        [import_id.into(), attempt.0.into()],
                    ))
                    .await?;
                requeue_later(ctx, import_id).await?;
            }
            Err(Stop(reason)) => {
                tracing::warn!(import_id, reason, "import interrupted");
                for from in ["queued", "importing"] {
                    set_attempt_status(&ctx.db, import_id, &attempt, "interrupted", from, Some(&reason)).await?;
                }
            }
        }
    }
    guard.close().await;
    Ok(())
}

/// The job: waits in place when jobs run inside the request (tests), and
/// gives its worker back when they run in the background.
///
/// # Errors
/// Only when the line can't even be read.
pub async fn run(ctx: &AppContext, import_id: i64) -> Result<()> {
    let waiting = match ctx.config.workers.mode {
        loco_rs::config::WorkerMode::BackgroundQueue => Waiting::GiveWorkerBack,
        _ => Waiting::Block,
    };
    run_with(ctx, import_id, waiting).await
}

/// Queues the job again a couple of seconds from now (review item 23).
async fn requeue_later(ctx: &AppContext, import_id: i64) -> Result<()> {
    use loco_rs::bgworker::BackgroundWorker;
    let pool = ctx.db.get_postgres_connection_pool();
    loco_rs::bgworker::pg::enqueue(
        pool,
        &<ImportWorker as BackgroundWorker<WorkerArgs>>::class_name(),
        serde_json::to_value(WorkerArgs { import_id })?,
        Utc::now() + chrono::Duration::seconds(2),
        None,
        None,
        None,
    )
    .await
    .map_err(|e| Error::Message(e.to_string()))?;
    Ok(())
}

/// How a claimed attempt ended without an error.
enum Ran {
    Done,
    /// Another import holds a table this one needs.
    WaitsForTable,
    /// Someone else's attempt took over the line.
    Superseded,
}

/// Owns the session-lock connection and its heartbeat. Closing it (or
/// dropping it, panics included) detaches the connection from the pool,
/// which closes it and frees the lock.
struct SessionLock {
    conn: std::sync::Arc<tokio::sync::Mutex<Option<sqlx::pool::PoolConnection<sqlx::Postgres>>>>,
    heartbeat: tokio::task::JoinHandle<()>,
}

impl SessionLock {
    fn new(conn: sqlx::pool::PoolConnection<sqlx::Postgres>) -> Self {
        let conn = std::sync::Arc::new(tokio::sync::Mutex::new(Some(conn)));
        let beat = conn.clone();
        let every = std::time::Duration::from_secs((stall_seconds() / 4).max(1));
        let heartbeat = tokio::spawn(async move {
            loop {
                tokio::time::sleep(every).await;
                let mut held = beat.lock().await;
                let Some(c) = held.as_mut() else { break };
                if sqlx::query("SELECT 1").execute(&mut **c).await.is_err() {
                    break;
                }
            }
        });
        Self { conn, heartbeat }
    }

    async fn close(self) {
        self.heartbeat.abort();
        if let Some(c) = self.conn.lock().await.take() {
            c.detach().close().await.ok();
        }
    }
}

impl Drop for SessionLock {
    fn drop(&mut self) {
        self.heartbeat.abort();
        if let Ok(mut held) = self.conn.try_lock() {
            if let Some(c) = held.take() {
                drop(c.detach());
            }
        }
    }
}

/// What a claimed import is doing before it writes ("reading", "waiting").
async fn set_phase(db: &DatabaseConnection, import_id: i64, phase: &str) -> Result<()> {
    db.execute_raw(Statement::from_sql_and_values(
        DatabaseBackend::Postgres,
        "UPDATE import_progresses SET phase = $1, updated_at = now() WHERE import_id = $2",
        [phase.into(), import_id.into()],
    ))
    .await?;
    Ok(())
}

/// Whether a database error is Postgres' lock timeout (55P03).
fn is_lock_timeout(e: &DbErr) -> bool {
    let text = e.to_string();
    text.contains("55P03") || text.contains("lock timeout")
}

async fn run_claimed(
    ctx: &AppContext,
    import_id: i64,
    attempt: Attempt,
    waiting: Waiting,
) -> std::result::Result<Ran, Stop> {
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
    let mut columns = import_columns::Model::plans(&column_rows);
    let into_existing = line.destination == "existing";

    set_phase(&ctx.db, import_id, "waiting").await?;
    let txn = ctx.db.begin().await?;
    // A frozen worker's transaction is ended by Postgres, freeing the table.
    txn.execute_unprepared(&format!(
        "SET LOCAL idle_in_transaction_session_timeout = '{}s'",
        stall_seconds()
    ))
    .await?;
    // Locks in the one order (design 6.1): tables in ascending id (link
    // targets shared, an existing destination exclusive), then a new
    // table's name.
    let destination = line.table_id.filter(|_| into_existing);
    let mut tables: Vec<(i64, bool)> = columns
        .iter()
        .filter(|c| !c.skipped)
        .filter_map(|c| c.spec.link_to)
        .filter(|t| Some(*t) != destination)
        .map(|t| (t, false))
        .chain(destination.map(|t| (t, true)))
        .collect();
    tables.sort_unstable();
    tables.dedup();
    // In the background a busy table isn't waited for inside a worker
    // (review item 23): the locks are tried, and the job is queued again.
    let try_only = waiting == Waiting::GiveWorkerBack;
    // One table's imports run in the order they were started (K27): while
    // an earlier line for the same destination is still waiting or running,
    // this one waits its turn.
    if try_only {
        let earlier = txn
            .query_one_raw(Statement::from_sql_and_values(
                DatabaseBackend::Postgres,
                // A claimed line counts only while its worker is alive (holds
                // its session lock), so a dead one can't block the table.
                "SELECT count(*) FROM imports WHERE id < $1 AND status IN ('queued', 'importing') \
                 AND (claimed_at IS NULL OR EXISTS (SELECT 1 FROM pg_locks l WHERE l.locktype = 'advisory' \
                      AND l.classid = 1 AND l.objid = imports.id AND l.objsubid = 2 AND l.granted)) \
                 AND ((destination = 'existing' AND table_id = $2) \
                   OR (destination = 'new' AND $2 IS NULL AND module_id = $3 AND lower(table_name) = lower($4)))",
                [
                    import_id.into(),
                    destination.into(),
                    module.id.into(),
                    line.table_name.clone().into(),
                ],
            ))
            .await?
            .and_then(|r| r.try_get_by_index::<i64>(0).ok())
            .unwrap_or(0);
        if earlier > 0 {
            return Ok(Ran::WaitsForTable);
        }
    }
    for (table_id, exclusive) in &tables {
        let sql = match (*exclusive, try_only) {
            (true, false) => "SELECT pg_advisory_xact_lock($1, $2)::text",
            (false, false) => "SELECT pg_advisory_xact_lock_shared($1, $2)::text",
            (true, true) => "SELECT pg_try_advisory_xact_lock($1, $2)::text",
            (false, true) => "SELECT pg_try_advisory_xact_lock_shared($1, $2)::text",
        };
        if !got_lock(&txn, sql, [LOCK_TABLE.into(), as_i32(*table_id).into()]).await? {
            return Ok(Ran::WaitsForTable);
        }
    }
    if destination.is_none() {
        let sql = if try_only {
            "SELECT pg_try_advisory_xact_lock($1, hashtext($2))::text"
        } else {
            "SELECT pg_advisory_xact_lock($1, hashtext($2))::text"
        };
        let name = format!("{}:{}", module.id, line.table_name.to_lowercase());
        if !got_lock(&txn, sql, [LOCK_NEW_TABLE_NAME.into(), name.into()]).await? {
            return Ok(Ran::WaitsForTable);
        }
    }
    if !set_attempt_status(&ctx.db, import_id, &attempt, "importing", "queued", None).await? {
        // Another attempt took the line over while this one waited.
        return Ok(Ran::Superseded);
    }
    set_phase(&ctx.db, import_id, "writing").await?;

    let access = Access::load(&txn, &user).await?;
    let (table, analysis) = if into_existing {
        into_existing_table(&txn, &access, &line, &sheet, header_row, &mut columns).await?
    } else {
        into_new_table(&txn, &access, &user, &module, &line, &sheet, header_row, &mut columns).await?
    };

    // Batches.
    // A forced failure for tests and trying it by hand: the config value,
    // or FAIL_IMPORT_AFTER_ROW read when the job runs.
    let fail_after = ctx
        .config
        .settings
        .as_ref()
        .and_then(|s| s.get("imports"))
        .and_then(|s| s.get("fail_after_row"))
        .and_then(serde_json::Value::as_u64)
        .or_else(|| std::env::var("FAIL_IMPORT_AFTER_ROW").ok()?.parse().ok());
    let previewed: std::collections::HashSet<u32> =
        serde_json::from_value(line.previewed_to_fix_rows.clone()).unwrap_or_default();
    let mut more_to_fix = 0i64;
    // Records this import saved, to re-check the waiting rows they touch.
    let mut saved_records: Vec<i64> = Vec::new();
    let note = SaveNote {
        actor: user.id,
        note: Some(format!("imported from {}", line.file_name)),
    };
    let mut added = 0i64;
    let mut updated = 0i64;
    let mut unchanged = 0i64;
    let mut sent_to_fix = 0i64;
    let mut done = 0usize;
    for chunk in analysis.rows.chunks(BATCH) {
        let mut writes = Vec::new();
        let mut fitting = Vec::new();
        let mut waiting = Vec::new();
        let mut refused_held: Vec<RefusedRow> = Vec::new();
        for row in chunk {
            if !row.fits() {
                waiting.push(rows_to_fix::Waiting {
                    row_number: row.number,
                    held: &row.held,
                    problems: row.problems.clone(),
                    action: row.action,
                    matched: row.matched,
                });
                continue;
            }
            match &row.outcome {
                plan::Outcome::Add => writes.push(RowWrite::Add(row.values.clone())),
                plan::Outcome::Update { id, version, changes } => writes.push(RowWrite::Update {
                    id: *id,
                    version: Some(*version),
                    changes: changes.iter().map(|c| (*c, row.values[*c].clone())).collect(),
                }),
                plan::Outcome::Unchanged { .. } => {
                    unchanged += 1;
                    continue;
                }
            }
            fitting.push(row);
        }
        let results = records::save(&txn, &table, &writes, &note).await?;
        let mut ids = Vec::new();
        for (r, row) in results.into_iter().zip(fitting) {
            match r {
                SaveResult::Saved { id } if matches!(row.outcome, plan::Outcome::Update { .. }) => {
                    updated += 1;
                    saved_records.push(id);
                }
                SaveResult::Saved { id } => {
                    added += 1;
                    ids.push(id);
                    saved_records.push(id);
                }
                // A rule the plan didn't see (someone saved the same key
                // meanwhile): the row waits too.
                SaveResult::Refused(problems) => {
                    let held = sheet
                        .rows
                        .iter()
                        .find(|r| r.number == row.number)
                        .map(|r| r.cells.iter().map(|(c, cell)| (*c, cell.to_held())).collect())
                        .unwrap_or_default();
                    refused_held.push((row.number, held, problems, row.action, row.matched));
                }
            }
        }
        for (number, held, problems, action, matched) in &refused_held {
            waiting.push(rows_to_fix::Waiting {
                row_number: *number,
                held,
                problems: problems.clone(),
                action,
                matched: *matched,
            });
        }
        sent_to_fix += i64::try_from(waiting.len()).unwrap_or(i64::MAX);
        more_to_fix += i64::try_from(waiting.iter().filter(|w| !previewed.contains(&w.row_number)).count())
            .unwrap_or(i64::MAX);
        rows_to_fix::insert(&txn, &table, import_id, &columns, waiting).await?;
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

    // Finish inside the transaction, so "done" and the rows commit together.
    let finished = txn
        .execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "UPDATE imports SET status = 'done', table_id = $1, added = $2, updated = $3, unchanged = $4, sent_to_fix = $5, more_to_fix = $6, updated_at = now() WHERE id = $7 AND status = 'importing' AND claimed_at = $8",
            [
                table.table.id.into(),
                added.into(),
                updated.into(),
                unchanged.into(),
                sent_to_fix.into(),
                more_to_fix.into(),
                import_id.into(),
                attempt.0.into(),
            ],
        ))
        .await?
        .rows_affected();
    if finished == 0 {
        // Another attempt owns the line now: commit nothing, say nothing.
        txn.rollback().await?;
        return Ok(Ran::Superseded);
    }
    txn.commit().await?;
    // After commit, in its own transaction: waiting rows re-checked against
    // the table as it now is (a repeated key whose first row went in now
    // "already exists"). Rows someone is fixing are skipped.
    // Rows this import saved can make others' waiting rows fit (a key
    // that now matches) or stop fitting (one now taken).
    if added + updated + sent_to_fix > 0 {
        rows_to_fix::recheck_saved(&ctx.db, table.table.id, &saved_records).await?;
    }
    Ok(Ran::Done)
}

/// Runs a lock query that answers true or false (a blocking lock answers
/// '' and always succeeds).
async fn got_lock<const N: usize>(
    txn: &sea_orm::DatabaseTransaction,
    sql: &str,
    values: [sea_orm::Value; N],
) -> std::result::Result<bool, DbErr> {
    let row = txn
        .query_one_raw(Statement::from_sql_and_values(DatabaseBackend::Postgres, sql, values))
        .await?;
    Ok(row.and_then(|r| r.try_get_by_index::<Option<String>>(0).ok().flatten()).as_deref() != Some("false"))
}

/// A new table: re-check the right to create it, plan, then create it late.
#[allow(clippy::too_many_arguments)]
async fn into_new_table(
    txn: &sea_orm::DatabaseTransaction,
    access: &Access,
    user: &users::Model,
    module: &modules::Model,
    line: &imports::Model,
    sheet: &Arc<crate::spreadsheet::Sheet>,
    header_row: Option<u32>,
    columns: &mut [ColumnPlan],
) -> std::result::Result<(TableDef, plan::Analysis), Stop> {
    if !access.can_create_tables(module.id) {
        return Err(Stop(format!(
            "You can no longer create tables in {}.",
            module.name
        )));
    }
    // Plan: reads only.
    let links = super::links::for_columns(txn, access, sheet, header_row, columns).await?;
    let resolved_columns = columns.to_vec();
    let sheet_for_plan = sheet.clone();
    let analysis = tokio::task::spawn_blocking(move || {
        plan::analyse(
            &sheet_for_plan,
            header_row,
            &resolved_columns,
            &NoExistingValues,
            &links,
            chrono_tz::Tz::UTC,
        )
    })
    .await
    .map_err(|e| Stop(e.to_string()))?;

    // DDL, late, with a bounded lock wait.
    txn.execute_unprepared("SET LOCAL lock_timeout = '30s'").await?;
    let new_columns: Vec<NewColumn> = columns
        .iter()
        .filter(|c| !c.skipped)
        .map(|c| NewColumn {
            name: c.name.clone(),
            spec: c.spec.clone(),
            required: c.required,
            unique: c.unique,
            key: c.key,
            display: c.display,
        })
        .collect();
    // A lock timeout (someone held the table) is retried once, inside a
    // savepoint so the import's transaction survives the failed attempt.
    let mut attempt = 0;
    let table = loop {
        attempt += 1;
        let savepoint = txn.begin().await?;
        match table_design::create_table(
            &savepoint,
            user.id,
            module.id,
            &module.name,
            &line.table_name,
            &new_columns,
        )
        .await
        {
            Ok(t) => {
                savepoint.commit().await?;
                break t;
            }
            Err(CreateProblem::NameTaken {
                module_name,
                table_name,
                ..
            }) => {
                return Err(Stop(format!(
                    "{module_name} already has a table called {table_name}."
                )))
            }
            Err(CreateProblem::Db(e)) if attempt == 1 && is_lock_timeout(&e) => {
                savepoint.rollback().await?;
            }
            Err(CreateProblem::Db(e)) => return Err(e.into()),
        }
    };
    txn.execute_unprepared("SET LOCAL lock_timeout = 0").await?;
    let kept: Vec<&mut ColumnPlan> = columns.iter_mut().filter(|c| !c.skipped).collect();
    for (plan, info) in kept.into_iter().zip(&table.columns) {
        plan.column_id = Some(info.id);
    }
    store_column_ids(txn, line.id, columns).await?;
    Ok((table, analysis))
}

/// An existing table: re-check it, its mapped columns and my rights, plan
/// against it as it is now, then add the new columns late.
async fn into_existing_table(
    txn: &sea_orm::DatabaseTransaction,
    access: &Access,
    line: &imports::Model,
    sheet: &Arc<crate::spreadsheet::Sheet>,
    header_row: Option<u32>,
    columns: &mut [ColumnPlan],
) -> std::result::Result<(TableDef, plan::Analysis), Stop> {
    let gone = || Stop(format!("{} has been removed; start a new import.", line.table_name));
    let table = TableDef::load(txn, line.table_id.unwrap_or_default())
        .await
        .map_err(|_| gone())?;
    if table.table.deleted_at.is_some() {
        return Err(gone());
    }
    if let Some(reason) = mapped_column_gone(&table, columns) {
        return Err(Stop(reason));
    }
    let mode = line.mode.as_deref().and_then(plan::Mode::from_name).unwrap_or(plan::Mode::Add);
    if mode != plan::Mode::Update && !access.can(table.table.id, Right::Add) {
        return Err(Stop(format!("You can no longer add records to {}.", table.table.name)));
    }
    if mode != plan::Mode::Add && !access.can(table.table.id, Right::Edit) {
        return Err(Stop(format!("You can no longer edit records in {}.", table.table.name)));
    }
    let adds_columns = columns.iter().any(|c| !c.skipped && c.added);
    if adds_columns && !access.can(table.table.id, Right::ChangeColumns) {
        return Err(Stop(format!(
            "You can no longer change the columns of {}.",
            table.table.name
        )));
    }

    // Plan: reads only, against the table as it is now.
    let links = super::links::for_columns(txn, access, sheet, header_row, columns).await?;
    let dest = plan::dest_existing(&table, columns);
    let plans = columns.to_vec();
    let sheet_for_plan = sheet.clone();
    let dest_for_read = dest.clone();
    let reads = tokio::task::spawn_blocking(move || {
        plan::read_rows(&sheet_for_plan, header_row, &plans, &dest_for_read, &links, chrono_tz::Tz::UTC)
    })
    .await
    .map_err(|e| Stop(e.to_string()))?;
    let mode = line.mode.as_deref().and_then(plan::Mode::from_name).unwrap_or(plan::Mode::Add);
    let analysis =
        review::decide_existing(txn, &table, columns, &dest, reads, mode, line.match_column_id).await?;

    // DDL, late: the added columns, last in the table's order.
    if adds_columns {
        txn.execute_unprepared("SET LOCAL lock_timeout = '30s'").await?;
        for plan in columns.iter_mut().filter(|c| !c.skipped && c.added) {
            let info = table_design::add_column(
                txn,
                table.table.id,
                &NewColumn {
                    name: plan.name.clone(),
                    spec: plan.spec.clone(),
                    required: false,
                    unique: false,
                    key: false,
                    display: false,
                },
            )
            .await?;
            plan.column_id = Some(info.id);
        }
        txn.execute_unprepared("SET LOCAL lock_timeout = 0").await?;
        store_column_ids(txn, line.id, columns).await?;
    }
    let table = TableDef::load(txn, table.table.id).await?;
    Ok((table, analysis))
}

/// "Notes no longer exists in Products; start a new import." for the first
/// mapped column the table no longer has.
#[must_use]
pub fn mapped_column_gone(table: &TableDef, columns: &[ColumnPlan]) -> Option<String> {
    columns
        .iter()
        .filter(|c| !c.skipped && !c.added)
        .find(|c| c.column_id.is_none_or(|id| !table.columns.iter().any(|t| t.id == id)))
        .map(|c| {
            format!(
                "{} no longer exists in {}; start a new import.",
                c.name, table.table.name
            )
        })
}

/// Each stored file column learns its table column (fixes read typed text
/// with its choices).
async fn store_column_ids(
    txn: &sea_orm::DatabaseTransaction,
    import_id: i64,
    columns: &[ColumnPlan],
) -> std::result::Result<(), DbErr> {
    for plan in columns.iter().filter(|c| c.column_id.is_some()) {
        txn.execute_raw(Statement::from_sql_and_values(
            DatabaseBackend::Postgres,
            "UPDATE import_columns SET column_id = $1 WHERE import_id = $2 AND position = $3",
            [
                plan.column_id.into(),
                import_id.into(),
                i64::from(plan.position).into(),
            ],
        ))
        .await?;
    }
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
    access: &Access,
    line: imports::Model,
    viewer: chrono_tz::Tz,
) -> Result<ImportLineView> {
    let line = line_status(ctx, line).await?;
    let table = match line.table_id {
        Some(id) => crate::models::_entities::tables::Entity::find_by_id(id).one(&ctx.db).await?,
        None => None,
    };
    let table_removed = table.as_ref().is_some_and(|t| t.deleted_at.is_some());
    let on_table = |right: Right| table.as_ref().is_some_and(|t| access.can(t.id, right));
    let can_download = on_table(Right::Edit);
    let can_undo = line.status == "done" && (line.created_by == access.user_id || on_table(Right::Own) || access.is_admin());
    let undone_text = match (line.undone_at, line.undone_by) {
        (Some(at), Some(by)) => {
            let name = users::Entity::find_by_id(by)
                .one(&ctx.db)
                .await?
                .map_or_else(String::new, |u| u.name);
            Some(format!("Undone by {name}, {}", when_text(at.with_timezone(&Utc), viewer)))
        }
        _ => None,
    };
    // Someone took the new table's name first: offer importing into it.
    let import_into = match (line.status.as_str(), line.destination.as_str(), line.module_id) {
        ("interrupted", "new", Some(module)) => table_design::find_by_name(&ctx.db, module, &line.table_name)
            .await?
            .filter(|t| access.can(t.id, Right::View))
            .map(|t| crate::dtos::imports::NamedRef { id: t.id, name: t.name }),
        _ => None,
    };
    let left_to_fix = if line.sent_to_fix > 0 {
        let open = rows_to_fix::open_count_of_import(&ctx.db, line.id).await?;
        Some(format!("{} of {} left to fix", count(open), count(u32::try_from(line.sent_to_fix).unwrap_or(0))))
    } else {
        None
    };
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
        "queued" if progress.as_ref().and_then(|p| p.phase.as_deref()) == Some("reading") => {
            Some("Reading the file…".to_string())
        }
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
    if line.updated > 0 {
        parts.push(format!("{} updated", count(to_u32(line.updated))));
    }
    if line.unchanged > 0 {
        parts.push(format!("{} unchanged", count(to_u32(line.unchanged))));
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
        can_download,
        can_undo,
        undone_text,
        table_removed,
        left_to_fix,
        more_to_fix_text: match line.more_to_fix {
            n if n <= 0 || line.status != "done" => None,
            1 => Some("1 more row went to Rows to fix because the table changed after the preview".into()),
            n => Some(format!(
                "{} more rows went to Rows to fix because the table changed after the preview",
                count(to_u32(n))
            )),
        },
        import_into,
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

/// A row `records::save` refused at write time: its number, held cells and
/// problems, sent to Rows to fix after the batch.
type RefusedRow = (
    u32,
    Vec<(u32, crate::spreadsheet::HeldCell)>,
    Vec<crate::spreadsheet::cell_values::reasons::Problem>,
    &'static str,
    Option<i64>,
);
