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

/// VERIFY-2 K13: discarding needs a reason, and only a waiting row can be
/// discarded.
#[tokio::test]
#[serial]
async fn discarding_needs_a_reason_and_a_waiting_row() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns).await.table_id.unwrap();
        let view = list(&request, &auth, table, "").await;
        let discard = |id: i64, reason: &'static str| {
            let request = &request;
            let auth = &auth;
            async move {
                request
                    .post(&format!("/api/rows-to-fix/{id}/discard"))
                    .add_header(auth.0.clone(), auth.1.clone())
                    .json(&serde_json::json!({"reason": reason}))
                    .await
            }
        };
        let r31 = row(&view, 31);
        let blank = discard(r31.id, "  ").await;
        assert_eq!(blank.status_code(), 400);
        assert_eq!(crate::support::error_text(&blank.text()), "Give a reason to discard this row.");
        // Row 17 is fixed and added; it can't be discarded.
        let rating = super::column_id(&view, "Rating");
        super::edit(&request, &auth, &row(&view, 17), &[(rating, "3")]).await;
        let added = discard(row(&view, 17).id, "oops").await;
        assert_eq!(added.status_code(), 409);
        assert_eq!(crate::support::error_text(&added.text()), "This row is no longer waiting.");
        assert_eq!(list(&request, &auth, table, "?status=added").await.rows.len(), 1);
    })
    .await;
}

/// VERIFY-3 K20: the waiting rows of a table in the trash can't be fixed,
/// saved, discarded or group-fixed.
#[tokio::test]
#[serial]
async fn a_trashed_tables_rows_refuse_fixes() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let table = import(&request, &auth, "suppliers.xlsx", bytes, columns).await.table_id.unwrap();
        let view = list(&request, &auth, table, "").await;
        let r17 = row(&view, 17);
        let rating = super::column_id(&view, "Rating");
        let removed = request.delete(&format!("/api/tables/{table}")).add_header(auth.0.clone(), auth.1.clone()).await;
        assert_eq!(removed.status_code(), 200);
        let refused = "Suppliers is in the trash; restore it to fix its rows.";
        let (status, body) = super::edit(&request, &auth, &r17, &[(rating, "3")]).await;
        assert_eq!((status, body["description"].as_str()), (409, Some(refused)));
        let saved = request.post(&format!("/api/rows-to-fix/{}/save", r17.id)).add_header(auth.0.clone(), auth.1.clone()).await;
        assert_eq!((saved.status_code().as_u16(), crate::support::error_text(&saved.text())), (409, refused.to_string()));
        let discarded = request
            .post(&format!("/api/rows-to-fix/{}/discard", r17.id))
            .add_header(auth.0.clone(), auth.1.clone())
            .json(&serde_json::json!({"reason": "x"}))
            .await;
        assert_eq!(crate::support::error_text(&discarded.text()), refused);
        let group = request
            .post(&format!("/api/tables/{table}/rows-to-fix/fixes"))
            .add_header(auth.0.clone(), auth.1.clone())
            .json(&serde_json::json!({"kind": "fill", "column_id": super::column_id(&view, "Supplier name"), "value": "X"}))
            .await;
        assert_eq!(crate::support::error_text(&group.text()), refused);
        assert!(!list(&request, &auth, table, "").await.can_fix, "Fix isn't offered");
    })
    .await;
}
