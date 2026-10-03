use featherbase::app::App;
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{import, list, row, suppliers_with_problems};
use crate::support;

/// Scenario: Discard a row
#[tokio::test]
#[serial]
async fn discard_a_row() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns)
            .await
            .table_id
            .unwrap();
        let r31 = row(&list(&request, &auth, table, "").await, 31);
        let response = request
            .post(&format!("/api/rows-to-fix/{}/discard", r31.id))
            .add_header(auth.0.clone(), auth.1.clone())
            .json(&serde_json::json!({"reason": "duplicate of row 3"}))
            .await;
        assert_eq!(response.status_code(), 200, "{}", response.text());
        let discarded = list(&request, &auth, table, "?status=discarded").await;
        let r = row(&discarded, 31);
        assert_eq!(
            (r.status.as_str(), r.discarded_reason.as_deref()),
            ("discarded", Some("duplicate of row 3"))
        );
        assert_eq!(list(&request, &auth, table, "").await.open_count, 2);
    })
    .await;
}
