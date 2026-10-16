//! VERIFY-2 K12: a waiting row keeps each cell's held value, and a re-check
//! or a save never changes it: 3.5 shown as 4 stays 3.5 and "has decimals",
//! ₹12.345 isn't 12.35, an error cell isn't text, a formula with no saved
//! value isn't blank. Through import → Rows to fix → Fill all.

use featherbase::{app::App, dtos::imports::ColumnChoice};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use super::{column_id, group_fix, import, list, row};
use crate::support::{
    self,
    workbooks::{self, t, C},
};

fn shown(name_required: bool) -> (Vec<u8>, Vec<ColumnChoice>) {
    let rupees = "[$₹-4009]#,##0.00";
    let mut rows = vec![
        vec![C::Blank, C::NumF(3.5, "0"), C::NumF(10.0, rupees), t("ok"), C::Formula("=1+1", "2")],
        vec![C::Blank, C::NumF(3.0, "0"), C::NumF(12.345, rupees), t("ok"), C::Formula("=1+1", "2")],
        vec![C::Blank, C::NumF(3.0, "0"), C::NumF(10.0, rupees), C::Formula("=NA()", "#N/A"), C::Formula("=1+1", "2")],
        vec![C::Blank, C::NumF(3.0, "0"), C::NumF(10.0, rupees), t("ok"), C::Formula("=B5*2", "")],
    ];
    rows.extend((6..=12).map(|i| vec![t(&format!("N{i}")), C::NumF(3.0, "0"), C::NumF(10.0, rupees), t("ok"), C::Formula("=1+1", "2")]));
    let bytes = workbooks::table(&["Name", "Qty", "Amount", "Note", "Total"], rows);
    let bytes = workbooks::without_formula_values(&bytes, &["E5"]);
    let mut columns = vec![
        ColumnChoice { position: 1, col_type: Some("Whole number".into()), ..Default::default() },
        ColumnChoice { position: 2, col_type: Some("Currency".into()), ..Default::default() },
        ColumnChoice { position: 3, col_type: Some("Text".into()), ..Default::default() },
        ColumnChoice { position: 4, col_type: Some("Whole number".into()), ..Default::default() },
    ];
    if name_required {
        columns.push(ColumnChoice { position: 0, required: Some(true), ..Default::default() });
    }
    (bytes, columns)
}

const REASONS: [(u32, &str); 4] = [
    (2, "Qty: “3.5” has decimals"),
    (3, "Amount: “12.345” has more decimals than ₹ allows"),
    (4, "Note: “#N/A” is an Excel error"),
    (5, "Total: has no saved value"),
];

#[tokio::test]
#[serial]
async fn waiting_rows_keep_their_held_values_through_fill_all() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = shown(true);
        let line = import(&request, &auth, "shown.xlsx", bytes, columns).await;
        assert_eq!(line.summary, "7 added · 4 sent to Rows to fix");
        let table = line.table_id.unwrap();
        let view = list(&request, &auth, table, "").await;
        for (number, reason) in REASONS {
            assert_eq!(row(&view, number).reason, format!("{reason}; Name: is blank"), "after the import's re-check");
        }
        group_fix(&request, &auth, table, "fill", column_id(&view, "Name"), Some("Filled"), None).await;
        let view = list(&request, &auth, table, "").await;
        for (number, reason) in REASONS {
            let r = row(&view, number);
            assert_eq!((r.status.as_str(), r.reason.as_str(), r.fits_now), ("open", reason, false));
        }
        let table_view: featherbase::dtos::tables::TableView = request
            .get(&format!("/api/tables/{table}"))
            .add_header(auth.0.clone(), auth.1.clone())
            .await
            .json();
        assert_eq!(table_view.total, 7, "nothing changed was saved");
        // Round all is offered for the held 3.5, and rounds it.
        // VERIFY-3 K25: two Round all offers say which column each rounds.
        let labels: Vec<&str> = view.fixes.iter().filter(|f| f.kind == "round").map(|f| f.label.as_str()).collect();
        assert_eq!(labels, ["Round all 1 in Qty", "Round all 1 in Amount"]);
    })
    .await;
}

#[tokio::test]
#[serial]
async fn waiting_rows_dont_fit_now_when_only_their_values_are_wrong() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = shown(false);
        let table = import(&request, &auth, "shown.xlsx", bytes, columns).await.table_id.unwrap();
        let view = list(&request, &auth, table, "").await;
        for (number, reason) in REASONS {
            let r = row(&view, number);
            assert_eq!((r.reason.as_str(), r.fits_now), (reason, false));
            let saved = request
                .post(&format!("/api/rows-to-fix/{}/save", r.id))
                .add_header(auth.0.clone(), auth.1.clone())
                .await;
            assert_eq!(saved.json::<serde_json::Value>()["status"], "open", "Save never changes a value");
        }
    })
    .await;
}
