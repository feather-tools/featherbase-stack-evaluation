//! Rows to fix: Assign and discuss; Who can fix.

use featherbase::app::App;
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{column_id, edit, import, list, row, suppliers_with_problems, Auth};
use crate::support;

async fn assign(request: &loco_rs::TestServer, auth: &Auth, table: i64, rows: &[i64], user: i64) -> (u16, String) {
    let response = request
        .post(&format!("/api/tables/{table}/rows-to-fix/assign"))
        .add_header(auth.0.clone(), auth.1.clone())
        .json(&serde_json::json!({ "rows": rows, "user_id": user }))
        .await;
    (response.status_code().as_u16(), support::error_text(&response.text()))
}

/// Suppliers by Siraj with rows 17, 25 and 31 waiting (to be added); Asha
/// may add and edit, Sam may only view.
async fn setup(request: &loco_rs::TestServer, ctx: &loco_rs::app::AppContext) -> (i64, Auth, Vec<i64>) {
    let siraj = support::siraj(request).await;
    let (bytes, columns) = suppliers_with_problems();
    let table = import(request, &siraj, "suppliers.xlsx", bytes, columns).await.table_id.unwrap();
    support::grant(ctx, table, 2, true, true, false).await;
    support::grant(ctx, table, 3, false, false, false).await;
    let ids = list(request, &siraj, table, "").await.rows.iter().map(|r| r.id).collect();
    (table, siraj, ids)
}

/// Scenario: Assign rows; Filter by person
#[tokio::test]
#[serial]
async fn assign_rows_and_filter_by_person() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (table, siraj, ids) = setup(&request, &ctx).await;
        assert_eq!(assign(&request, &siraj, table, &ids, 2).await.0, 200);
        let asha = support::sign_in(&request, "asha@example.com").await;
        let mine = list(&request, &asha, table, "?assigned=me").await;
        assert_eq!(mine.rows.len(), 3, "Asha sees them under Assigned to me");
        assert!(mine.rows.iter().all(|r| r.assigned_to.as_ref().map(|a| a.name.as_str()) == Some("Asha")));
        assert_eq!(list(&request, &siraj, table, "?assigned=2").await.rows.len(), 3);
        assert_eq!(list(&request, &siraj, table, "?assigned=me").await.rows.len(), 0);
    })
    .await;
}

/// Scenario: Only people who can fix
#[tokio::test]
#[serial]
async fn only_people_who_can_fix() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (table, siraj, ids) = setup(&request, &ctx).await;
        // Ravi may edit but not add: these rows are to be added.
        support::grant(&ctx, table, 4, false, true, false).await;
        let people: Vec<serde_json::Value> = request
            .get(&format!("/api/tables/{table}/rows-to-fix/assignees"))
            .add_header(siraj.0.clone(), siraj.1.clone())
            .await
            .json();
        let names: Vec<&str> = people.iter().map(|p| p["name"].as_str().unwrap()).collect();
        assert!(names.contains(&"Asha") && !names.contains(&"Sam"), "{names:?}");
        assert_eq!(assign(&request, &siraj, table, &ids, 3).await, (400, "Sam can't fix these rows.".to_string()));
        assert_eq!(assign(&request, &siraj, table, &ids, 4).await, (400, "Ravi can't fix these rows.".to_string()));
    })
    .await;
}

/// Scenario: Comment on a row; A viewer can't fix
#[tokio::test]
#[serial]
async fn a_viewer_comments_but_cant_fix() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (table, _, _) = setup(&request, &ctx).await;
        let sam = support::sign_in(&request, "sam@example.com").await;
        let view = list(&request, &sam, table, "").await;
        let r17 = row(&view, 17);
        assert!(!r17.can_fix && !view.can_fix, "Sam sees Rows to fix but can't fix");
        let comment = request
            .post(&format!("/api/rows-to-fix/{}/comments", r17.id))
            .add_header(sam.0.clone(), sam.1.clone())
            .json(&serde_json::json!({ "text": "The right code is SUP-019" }))
            .await;
        assert_eq!(comment.status_code(), 200, "{}", comment.text());
        let r17 = row(&list(&request, &sam, table, "").await, 17);
        assert_eq!(r17.comments.len(), 1);
        assert_eq!((r17.comments[0].who.as_str(), r17.comments[0].text.as_str()), ("Sam", "The right code is SUP-019"));
        assert!(!r17.comments[0].when.is_empty());
        let (status, _) = edit(&request, &sam, &r17, &[(column_id(&view, "Rating"), "3")]).await;
        assert_eq!(status, 403, "Sam can't edit the row");
        let discard = request
            .post(&format!("/api/rows-to-fix/{}/discard", r17.id))
            .add_header(sam.0.clone(), sam.1.clone())
            .json(&serde_json::json!({ "reason": "no" }))
            .await;
        assert_eq!(discard.status_code(), 403, "nor discard it");
    })
    .await;
}
