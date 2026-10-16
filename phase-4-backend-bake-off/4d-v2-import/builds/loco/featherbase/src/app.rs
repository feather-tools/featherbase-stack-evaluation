use async_trait::async_trait;
use loco_rs::{
    app::{AppContext, Hooks, Initializer},
    bgworker::{BackgroundWorker, Queue},
    boot::{create_app, BootResult, StartMode},
    config::Config,
    controller::AppRoutes,
    db,
    environment::Environment,
    prelude::ConnectionTrait,
    storage::{self, Storage},
    task::Tasks,
    Result,
};
use migration::Migrator;
use std::path::Path;

#[allow(unused_imports)]
use crate::{
    controllers,
    models::{
        _entities::{module_rights, modules, users},
        spreadsheet_import::sheets::ParsedSheets,
    },
    tasks,
};

pub struct App;
#[async_trait]
impl Hooks for App {
    fn app_name() -> &'static str {
        env!("CARGO_CRATE_NAME")
    }

    fn app_version() -> String {
        format!(
            "{} ({})",
            env!("CARGO_PKG_VERSION"),
            option_env!("BUILD_SHA")
                .or(option_env!("GITHUB_SHA"))
                .unwrap_or("dev")
        )
    }

    async fn boot(
        mode: StartMode,
        environment: &Environment,
        config: Config,
    ) -> Result<BootResult> {
        create_app::<Self, Migrator>(mode, environment, config).await
    }

    async fn initializers(_ctx: &AppContext) -> Result<Vec<Box<dyn Initializer>>> {
        Ok(vec![])
    }

    /// Original files go through Loco's storage: the local disk under
    /// `settings.storage.dir` (development), or memory (tests). Parsed sheets
    /// are kept in the shared store between review calls.
    async fn after_context(ctx: AppContext) -> Result<AppContext> {
        let settings = ctx.config.settings.clone().unwrap_or_default();
        let storage = settings.get("storage");
        let driver = storage
            .and_then(|s| s.get("driver"))
            .and_then(serde_json::Value::as_str)
            .unwrap_or("local");
        let store = if driver == "memory" {
            storage::drivers::mem::new()
        } else {
            let dir = storage
                .and_then(|s| s.get("dir"))
                .and_then(serde_json::Value::as_str)
                .unwrap_or("storage");
            std::fs::create_dir_all(dir)?;
            storage::drivers::local::new_with_prefix(dir).map_err(Box::from)?
        };
        ctx.shared_store.insert(ParsedSheets::default());
        Ok(ctx
            .into_builder()
            .storage(Storage::single(store).into())
            .build())
    }

    fn routes(_ctx: &AppContext) -> AppRoutes {
        AppRoutes::with_default_routes() // controller routes below
            .add_route(controllers::rows_to_fix::routes())
            .add_route(controllers::me::routes())
            .add_route(controllers::modules::routes())
            .add_route(controllers::tables::routes())
            .add_route(controllers::imports::routes())
            .add_route(controllers::uploads::routes())
            .add_route(controllers::auth::routes())
    }
    async fn connect_workers(ctx: &AppContext, queue: &Queue) -> Result<()> {
        queue
            .register(crate::workers::import::Worker::build(ctx))
            .await?;
        Ok(())
    }

    #[allow(unused_variables)]
    fn register_tasks(tasks: &mut Tasks) {
        tasks.register(tasks::prune_uploads::PruneUploads);
        // tasks-inject (do not remove)
        tasks.register(tasks::user_create::UserCreate);
        tasks.register(tasks::user_delete::UserDelete);
    }
    /// A clean slate for each test: every fixed table, and every runtime
    /// table in the `data` schema.
    async fn truncate(ctx: &AppContext) -> Result<()> {
        ctx.db
            .execute_unprepared(
                "DROP SCHEMA IF EXISTS data CASCADE; CREATE SCHEMA data;
                 TRUNCATE added_records, import_progresses, import_columns, imports,
                   record_changes, uploads, table_rights, columns, tables,
                   module_rights, modules, users RESTART IDENTITY CASCADE;",
            )
            .await?;
        Ok(())
    }
    async fn seed(ctx: &AppContext, base: &Path) -> Result<()> {
        let path = |f: &str| base.join(f).display().to_string();
        db::seed::<users::ActiveModel>(&ctx.db, &path("users.yaml")).await?;
        db::seed::<modules::ActiveModel>(&ctx.db, &path("modules.yaml")).await?;
        db::seed::<module_rights::ActiveModel>(&ctx.db, &path("module_rights.yaml")).await?;
        Ok(())
    }
}
