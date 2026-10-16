//! Rows to fix, Fix a row, for rows from "Update matching rows" imports.

use featherbase::app::App;
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{column_id, edit, list, row};
use crate::{
    spreadsheet_import::existing::{self, into, mode, price_list, records},
    support::{self, workbooks::{t, C}},
};

/// Scenario: A fixed row updates its record
#[tokio::test]
#[serial]
async fn a_fixed_row_updates_its_record() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        let file = crate::support::workbooks::table(&["Code", "Price"], vec![vec![t("P-104"), t("abc")], vec![t("P-105"), C::Num(1.0)]]);
        existing::import(&request, &auth, "prices.xlsx", file, &into(table, vec![])).await;
        let view = list(&request, &auth, table, "").await;
        let r2 = row(&view, 2);
        assert_eq!((r2.action.as_str(), r2.reason.as_str()), ("update", "Price: “abc” isn't a number"));
        let (status, body) = edit(&request, &auth, &r2, &[(column_id(&view, "Price"), "120")]).await;
        assert_eq!((status, body["status"].as_str()), (200, Some("updated")), "{body}");
        let (_, rows) = records(&request, &auth, table).await;
        assert_eq!(rows[3], ["P-104", "Part 4", "120", "5"]);
        assert_eq!(rows.len(), 10, "nothing added");
    })
    .await;
}

/// Scenario: A corrected key is matched again
#[tokio::test]
#[serial]
async fn a_corrected_key_is_matched_again() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        existing::import(&request, &auth, "prices.xlsx", price_list(&[("P-900", Some(77.0))]), &into(table, vec![])).await;
        let view = list(&request, &auth, table, "").await;
        let r2 = row(&view, 2);
        assert_eq!(r2.reason, "Code: “P-900” matches no row in Products");
        let (status, body) = edit(&request, &auth, &r2, &[(column_id(&view, "Code"), "P-104")]).await;
        assert_eq!((status, body["status"].as_str()), (200, Some("updated")), "{body}");
        let (_, rows) = records(&request, &auth, table).await;
        assert_eq!(rows[3], ["P-104", "Part 4", "77", "5"], "P-104 updated, its code as stored");
    })
    .await;
}

/// Scenario: A row that starts to fit
#[tokio::test]
#[serial]
async fn a_row_that_starts_to_fit() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = existing::products(&request, &auth).await;
        existing::import(&request, &auth, "prices.xlsx", price_list(&[("P-900", Some(77.0))]), &into(table, vec![])).await;
        // Someone then adds P-900.
        existing::import(&request, &auth, "new.xlsx", price_list(&[("P-900", Some(1.0))]), &mode(table, "add")).await;
        let r2 = row(&list(&request, &auth, table, "").await, 2);
        assert_eq!((r2.status.as_str(), r2.reason.as_str(), r2.fits_now), ("open", "", true), "Fits now, not saved");
        let (_, rows) = records(&request, &auth, table).await;
        assert_eq!(rows[10], ["P-900", "", "1", ""], "not updated by itself");
    })
    .await;
}
