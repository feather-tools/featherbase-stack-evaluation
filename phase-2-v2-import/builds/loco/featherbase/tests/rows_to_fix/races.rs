//! VERIFY-3 K19: a fix and a Save racing on one waiting row add it once,
//! and never answer 500.

use featherbase::{app::App, dtos::imports::ColumnChoice};
use loco_rs::testing::prelude::*;
use sea_orm::{ConnectionTrait, DatabaseBackend, Statement};
use serial_test::serial;

use super::{column_id, import, list, Auth};
use crate::support::{self, workbooks::{self, t}};

const ROWS: u32 = 80;

async fn race(request: &loco_rs::TestServer, ctx: &loco_rs::app::AppContext, keyed: bool) {
    let auth: Auth = support::siraj(request).await;
    let rows = (1..=ROWS).map(|i| vec![t(&format!("R{i}")), t("n/a")]).collect();
    let mut columns = vec![ColumnChoice { position: 1, col_type: Some("Whole number".into()), ..Default::default() }];
    if keyed {
        columns.push(ColumnChoice { position: 0, key: Some(true), ..Default::default() });
    }
    let table = import(request, &auth, "race.xlsx", workbooks::table(&["Ref", "Qty"], rows), columns).await.table_id.unwrap();
    let view = list(request, &auth, table, "").await;
    let qty = column_id(&view, "Qty");
    let mut statuses = Vec::new();
    for r in &view.rows {
        let edit = request
            .patch(&format!("/api/rows-to-fix/{}", r.id))
            .add_header(auth.0.clone(), auth.1.clone())
            .json(&serde_json::json!({ "version": r.version, "cells": [{ "column_id": qty, "text": "3" }] }));
        let save = async {
            let mut codes = Vec::new();
            for _ in 0..6 {
                let response = request.post(&format!("/api/rows-to-fix/{}/save", r.id)).add_header(auth.0.clone(), auth.1.clone()).await;
                codes.push(response.status_code().as_u16());
                if response.status_code() != 200 || response.json::<serde_json::Value>()["status"] != "open" {
                    break;
                }
            }
            codes
        };
        let (edited, saved) = tokio::join!(edit, save);
        statuses.push(edited.status_code().as_u16());
        statuses.extend(saved);
    }
    assert!(statuses.iter().all(|s| *s < 500), "no 500: {statuses:?}");
    let records = ctx
        .db
        .query_one_raw(Statement::from_string(DatabaseBackend::Postgres, format!("SELECT count(*) FROM data.t_{table}")))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index::<i64>(0)
        .unwrap();
    assert_eq!(records, i64::from(ROWS), "each row joins the table once");
}

#[tokio::test]
#[serial]
async fn a_fix_and_a_save_add_a_row_once() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        race(&request, &ctx, false).await;
    })
    .await;
}

#[tokio::test]
#[serial]
async fn a_fix_and_a_save_on_a_keyed_table_never_fail() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        race(&request, &ctx, true).await;
    })
    .await;
}

/// VERIFY-4 K31: on rows already showing "Fits now" (Asha may edit but not
/// add, so her fixes wait), an edit and a Save racing each other still add
/// each row once: only the row lock serialises them.
#[tokio::test]
#[serial]
async fn a_fix_and_a_save_on_rows_that_fit_now_add_each_once() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth: Auth = support::siraj(&request).await;
        let rows = (1..=ROWS).map(|i| vec![t(&format!("R{i}")), t("n/a")]).collect();
        let columns = vec![ColumnChoice { position: 1, col_type: Some("Whole number".into()), ..Default::default() }];
        let table = import(&request, &auth, "race.xlsx", workbooks::table(&["Ref", "Qty"], rows), columns).await.table_id.unwrap();
        support::grant(&ctx, table, 2, false, true, false).await;
        let asha = support::sign_in(&request, "asha@example.com").await;
        let view = list(&request, &asha, table, "").await;
        let qty = column_id(&view, "Qty");
        for r in &view.rows {
            let (status, body) = super::edit(&request, &asha, r, &[(qty, "3")]).await;
            assert_eq!((status, body["fits_now"].as_bool()), (200, Some(true)));
        }
        let view = list(&request, &auth, table, "").await;
        let mut statuses = Vec::new();
        for r in &view.rows {
            let edit = request
                .patch(&format!("/api/rows-to-fix/{}", r.id))
                .add_header(auth.0.clone(), auth.1.clone())
                .json(&serde_json::json!({ "version": r.version, "cells": [{ "column_id": qty, "text": "4" }] }));
            let save = request.post(&format!("/api/rows-to-fix/{}/save", r.id)).add_header(auth.0.clone(), auth.1.clone());
            let (e, s) = tokio::join!(edit, save);
            statuses.push(e.status_code().as_u16());
            statuses.push(s.status_code().as_u16());
        }
        assert!(statuses.iter().all(|s| *s < 500), "no 500: {statuses:?}");
        let records = ctx
            .db
            .query_one_raw(Statement::from_string(DatabaseBackend::Postgres, format!("SELECT count(*) FROM data.t_{table}")))
            .await
            .unwrap()
            .unwrap()
            .try_get_by_index::<i64>(0)
            .unwrap();
        assert_eq!(records, i64::from(ROWS), "each row joins the table once");
    })
    .await;
}

/// VERIFY-4 K26: with 50,000 rows waiting, a fix that adds one answers in
/// under a second, and the list comes a page at a time.
#[tokio::test]
#[serial]
async fn a_fix_stays_fast_with_50_000_rows_waiting() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth: Auth = support::siraj(&request).await;
        let rows = (1..=50_000).map(|i| vec![t(&format!("R{i}")), t("n/a")]).collect();
        let columns = vec![
            ColumnChoice { position: 0, key: Some(true), ..Default::default() },
            ColumnChoice { position: 1, col_type: Some("Whole number".into()), ..Default::default() },
        ];
        let table = import(&request, &auth, "many.xlsx", workbooks::table(&["Ref", "Qty"], rows), columns).await.table_id.unwrap();
        let started = std::time::Instant::now();
        let page = list(&request, &auth, table, "?page=2&page_size=100").await;
        let listed = started.elapsed();
        assert_eq!((page.rows.len(), page.open_count, page.total), (100, 50_000, 50_000));
        assert_eq!(page.rows[0].row_number, 102, "the second page");
        assert!(listed < std::time::Duration::from_secs(1), "the list took {listed:?}");
        let qty = column_id(&page, "Qty");
        for r in page.rows.iter().take(3) {
            let started = std::time::Instant::now();
            let (status, body) = super::edit(&request, &auth, r, &[(qty, "3")]).await;
            let took = started.elapsed();
            assert_eq!((status, body["status"].as_str()), (200, Some("added")));
            assert!(took < std::time::Duration::from_secs(1), "a fix took {took:?}");
        }
    })
    .await;
}
