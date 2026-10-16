//! VERIFY-3 K25 and the record version check on updates.

use featherbase::{app::App, dtos::imports::{ColumnChoice, ImportChoices}};
use loco_rs::testing::prelude::*;
use sea_orm::{ConnectionTrait, DatabaseBackend, Statement};
use serial_test::serial;

use super::{column_id, edit, list, row};
use crate::{
    spreadsheet_import::existing::{self, into, mode, price_list},
    support::{self, workbooks::{self, t, C}},
};

/// An Excel error's text never becomes a choice option.
#[tokio::test]
#[serial]
async fn an_excel_error_is_never_an_option() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = (1..=12)
            .map(|i| vec![t(&format!("R{i}")), if i % 4 == 0 { C::Formula("=NA()", "#N/A") } else { t("fine") }])
            .collect();
        let choice = ColumnChoice { position: 1, col_type: Some("Single choice".into()), ..Default::default() };
        let choices = ImportChoices { columns: vec![choice], ..ImportChoices { module_id: Some(1), ..Default::default() } };
        let (_, review) = existing::review(&request, &auth, "errors.xlsx", workbooks::table(&["Ref", "State"], rows), &choices).await;
        assert_eq!(review.columns[1].options, ["fine"]);
    })
    .await;
}

/// Undo's update count includes records updated later from its Rows to fix.
#[tokio::test]
#[serial]
async fn undo_counts_updates_made_from_rows_to_fix() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = workbooks::table(&["Code", "Price"], vec![vec![t("P-101"), C::Num(1.0)], vec![t("P-102"), t("abc")]]);
        let (_, line) = existing::import(&request, &auth, "prices.xlsx", file, &into(table, vec![])).await;
        let view = list(&request, &auth, table, "").await;
        edit(&request, &auth, &row(&view, 3), &[(column_id(&view, "Price"), "2")]).await;
        let w: serde_json::Value = request.get(&format!("/api/imports/{}/undo", line.id)).add_header(auth.0.clone(), auth.1.clone()).await.json();
        assert_eq!(w["sentences"][0], "2 rows were updated; undo can't restore their old values");
    })
    .await;
}

/// Sam reviewing into Sales hears about Sales, not Purchasing; a start
/// refused for a lost right names only the right the mode needs.
#[tokio::test]
#[serial]
async fn refusals_name_the_module_and_the_right() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let sam = support::sign_in(&request, "sam@example.com").await;
        let sales = ImportChoices { module_id: Some(2), ..Default::default() };
        let (_, review) = existing::review(&request, &sam, "suppliers.xlsx", workbooks::suppliers(3), &sales).await;
        assert!(review.blocking.contains(&"You can't create tables in Sales.".to_string()), "{:?}", review.blocking);

        let siraj = support::siraj(&request).await;
        let table = existing::products(&request, &siraj).await;
        support::grant(&ctx, table, 3, true, false, false).await;
        let adding = mode(table, "add");
        let (upload, review) = existing::review(&request, &sam, "new.xlsx", price_list(&[("Q-1", Some(1.0))]), &adding).await;
        ctx.db
            .execute_raw(Statement::from_string(DatabaseBackend::Postgres, format!("UPDATE table_rights SET can_add = false WHERE table_id = {table} AND user_id = 3")))
            .await
            .unwrap();
        let refused = support::start(&request, &sam, &upload, &adding, &review.preview.to_fix_rows).await.unwrap_err();
        assert_eq!(refused.1, "You can no longer add records to Products.");
    })
    .await;
}

/// Comment times show in the viewer's time zone (the browser's, when the
/// profile has none).
#[tokio::test]
#[serial]
async fn comment_times_are_in_my_time_zone() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = super::suppliers_with_problems();
        let table = super::import(&request, &auth, "suppliers.xlsx", bytes, columns).await.table_id.unwrap();
        support::grant(&ctx, table, 3, false, false, false).await;
        let sam = support::sign_in(&request, "sam@example.com").await;
        let r = row(&list(&request, &sam, table, "").await, 17);
        request.post(&format!("/api/rows-to-fix/{}/comments", r.id)).add_header(sam.0.clone(), sam.1.clone()).json(&serde_json::json!({"text": "hi"})).await;
        let at = ctx
            .db
            .query_one_raw(Statement::from_string(DatabaseBackend::Postgres, "SELECT created_at FROM row_comments".to_string()))
            .await
            .unwrap()
            .unwrap()
            .try_get_by_index::<chrono::DateTime<chrono::FixedOffset>>(0)
            .unwrap();
        let india: chrono_tz::Tz = "Asia/Kolkata".parse().unwrap();
        let expected = featherbase::models::spreadsheet_import::run::when_text(at.with_timezone(&chrono::Utc), india);
        let shown = row(&list(&request, &sam, table, "?tz=Asia/Kolkata").await, 17);
        assert_eq!(shown.comments[0].when, expected);
    })
    .await;
}

/// Two fixes updating one record at once: neither loses the other's change
/// (records carry a version; an update checks it).
#[tokio::test]
#[serial]
async fn two_fixes_of_one_record_never_lose_an_update() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let bad: Vec<Vec<C>> = (1..=10).map(|i| vec![t(&format!("P-1{i:02}")), t("abc")]).collect();
        existing::import(&request, &auth, "a.xlsx", workbooks::table(&["Code", "Price"], bad.clone()), &into(table, vec![])).await;
        existing::import(&request, &auth, "b.xlsx", workbooks::table(&["Code", "Price"], bad), &into(table, vec![])).await;
        let view = list(&request, &auth, table, "").await;
        let price = column_id(&view, "Price");
        for number in 2..=11 {
            let pair: Vec<_> = view.rows.iter().filter(|r| r.row_number == number).cloned().collect();
            let (seven, eight) = ([(price, "7")], [(price, "8")]);
            let (a, b) = tokio::join!(edit(&request, &auth, &pair[0], &seven), edit(&request, &auth, &pair[1], &eight));
            assert!(a.0 < 500 && b.0 < 500);
        }
        // Each record's history is one chain: every update starts from the
        // value the one before it left.
        let chains = ctx
            .db
            .query_all_raw(Statement::from_string(
                DatabaseBackend::Postgres,
                format!("SELECT record_id, version, changes::text FROM record_changes WHERE table_id = {table} AND kind = 'updated' ORDER BY record_id, version"),
            ))
            .await
            .unwrap();
        let mut last: std::collections::HashMap<i64, (i64, String)> = std::collections::HashMap::new();
        for r in &chains {
            let (id, version, changes): (i64, i64, String) = (r.try_get_by_index(0).unwrap(), r.try_get_by_index(1).unwrap(), r.try_get_by_index(2).unwrap());
            let v: serde_json::Value = serde_json::from_str(&changes).unwrap();
            let (from, to) = v.as_object().unwrap().values().next().map(|c| (c["from"].to_string(), c["to"].to_string())).unwrap();
            if let Some((prev_version, prev_to)) = last.get(&id) {
                assert_eq!((version, from.as_str()), (prev_version + 1, prev_to.as_str()), "record {id} lost an update");
            }
            last.insert(id, (version, to));
        }
    })
    .await;
}

/// VERIFY-4 K28, V16: a fix that changes nothing in its record is marked
/// updated (the owner's four statuses), but undo counts only records whose
/// values changed.
#[tokio::test]
#[serial]
async fn a_fix_that_changes_nothing_isnt_counted_as_an_update() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = workbooks::table(&["Code", "Price"], vec![vec![t("P-101"), C::Num(1.0)], vec![t("P-103"), t("abc")]]);
        let (_, line) = existing::import(&request, &auth, "prices.xlsx", file, &into(table, vec![])).await;
        let view = list(&request, &auth, table, "").await;
        // P-103's price is already 300.
        let (status, body) = edit(&request, &auth, &row(&view, 3), &[(column_id(&view, "Price"), "300")]).await;
        assert_eq!((status, body["status"].as_str()), (200, Some("updated")));
        let w: serde_json::Value = request.get(&format!("/api/imports/{}/undo", line.id)).add_header(auth.0.clone(), auth.1.clone()).await.json();
        assert_eq!(w["sentences"][0], "1 row was updated; undo can't restore its old values");
    })
    .await;
}
