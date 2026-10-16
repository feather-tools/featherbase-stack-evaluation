use featherbase::{
    app::App,
    workers::import::{Worker, WorkerArgs},
};
use loco_rs::{bgworker::BackgroundWorker, testing::prelude::*};
use serial_test::serial;

#[tokio::test]
#[serial]
async fn an_unknown_import_does_nothing() {
    let boot = boot_test::<App>().await.unwrap();

    // Execute the worker ensuring that it operates in 'ForegroundBlocking' mode, which prevents the addition of your worker to the background
    assert!(
        Worker::perform_later(&boot.app_context, WorkerArgs { import_id: 999_999 })
            .await
            .is_ok()
    );
    // Include additional assert validations after the execution of the worker
}
