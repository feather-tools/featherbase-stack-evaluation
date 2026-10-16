use featherbase::app::App;
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support;

#[tokio::test]
#[serial]
async fn a_seeded_person_signs_in() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::sign_in(&request, "asha@example.com").await;
        let me = request
            .get("/api/me")
            .add_header(auth.0, auth.1)
            .await
            .json::<serde_json::Value>();
        assert_eq!(me["name"], "Asha");
    })
    .await;
}

#[tokio::test]
#[serial]
async fn a_wrong_password_is_refused() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let response = request
            .post("/api/auth/login")
            .json(&serde_json::json!({ "email": "asha@example.com", "password": "nope" }))
            .await;
        assert_eq!(response.status_code(), 401);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn there_is_no_public_sign_up() {
    request::<App, _, _>(|request, _ctx| async move {
        let response = request
            .post("/api/auth/register")
            .json(&serde_json::json!({ "email": "x@example.com", "password": "12341234", "name": "X" }))
            .await;
        assert!(response.status_code().is_client_error());
    })
    .await;
}
