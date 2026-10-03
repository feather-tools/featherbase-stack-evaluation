use featherbase::app::App;
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{column_id, edit, import, list, row, suppliers_with_problems};
use crate::support;

/// Scenario: Editing isn't enough to add
#[tokio::test]
#[serial]
async fn editing_isnt_enough_to_add() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let siraj = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &siraj, "suppliers.xlsx", bytes, columns).await.table_id.unwrap();
        // Asha can edit records but not add them.
        support::grant(&ctx, table, 2, false, true, false).await;
        let asha = support::sign_in(&request, "asha@example.com").await;
        let view = list(&request, &asha, table, "").await;
        let r17 = row(&view, 17);
        assert!(!r17.can_save, "Save isn't offered");
        let (status, body) = edit(&request, &asha, &r17, &[(column_id(&view, "Rating"), "3")]).await;
        assert_eq!((status, body["status"].as_str()), (200, Some("open")), "the change is kept, the row stays open");
        let saved = request
            .post(&format!("/api/rows-to-fix/{}/save", r17.id))
            .add_header(asha.0.clone(), asha.1.clone())
            .await;
        assert_eq!(saved.status_code(), 403);
        let discard = request
            .post(&format!("/api/rows-to-fix/{}/discard", r17.id))
            .add_header(asha.0.clone(), asha.1.clone())
            .json(&serde_json::json!({"reason": "not needed"}))
            .await;
        assert_eq!(discard.status_code(), 200, "she can discard the row");
    })
    .await;
}
