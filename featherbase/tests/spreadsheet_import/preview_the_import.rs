use featherbase::{
    app::App,
    dtos::imports::{ColumnChoice, ImportChoices, Review},
    models::spreadsheet_import::plan::left_out,
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{
    self,
    workbooks::{self, t, C},
};

/// Scenario: Everything fits
#[tokio::test]
#[serial]
async fn everything_fits() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(40))
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        assert_eq!(review.preview.counts_text, "40 will be added");
        assert_eq!(review.preview.button_label, "Import 40 rows");
        assert!(review.can_import, "{:?}", review.blocking);
    })
    .await;
}

async fn review_of(
    request: &loco_rs::TestServer,
    bytes: Vec<u8>,
    columns: Vec<ColumnChoice>,
) -> Review {
    let auth = support::siraj(request).await;
    let up = support::upload(request, &auth, "suppliers.xlsx", bytes)
        .await
        .unwrap();
    let choices = ImportChoices {
        module_id: Some(1),
        columns,
        ..Default::default()
    };
    support::review(request, &auth, &up.id, &choices).await
}

/// Scenario: Rows that will need fixing
#[tokio::test]
#[serial]
async fn rows_that_will_need_fixing() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let rows = (2..=41)
            .map(|r| {
                let name = if r == 25 {
                    C::Blank
                } else {
                    t(&format!("Supplier {r}"))
                };
                let rating = if r == 17 || r == 31 {
                    t("n/a")
                } else {
                    C::Num(3.0)
                };
                vec![name, rating]
            })
            .collect();
        let columns = vec![
            ColumnChoice {
                position: 0,
                required: Some(true),
                ..Default::default()
            },
            ColumnChoice {
                position: 1,
                col_type: Some("Whole number".into()),
                ..Default::default()
            },
        ];
        let review = review_of(
            &request,
            workbooks::table(&["Supplier name", "Rating"], rows),
            columns,
        )
        .await;
        assert_eq!(
            review.preview.counts_text,
            "37 will be added · 3 will go to Rows to fix"
        );
        assert_eq!(
            review.preview.groups,
            [
                "Rating: isn't a whole number (2)",
                "Supplier name: is blank (1)"
            ]
        );
        assert!(review.can_import, "{:?}", review.blocking);
    })
    .await;
}

/// Scenario: Rows left out
#[test]
fn rows_left_out() {
    let sheet = support::sheet(workbooks::one_sheet(vec![
        vec![t("Supplier list 2026")],
        vec![],
        vec![t("Name"), t("Code")],
        vec![t("A"), t("1")],
        vec![],
        vec![t("B"), t("2")],
        vec![],
        vec![],
        vec![t("C"), t("3")],
    ]));
    assert_eq!(
        left_out(&sheet, Some(3)).as_deref(),
        Some("Rows 1–2 above the header and 3 empty rows are not imported")
    );
}

/// Scenario: Each left-out case
#[test]
fn each_left_out_case() {
    let header_on = |n: usize, gaps: &[usize]| {
        let mut rows: Vec<Vec<C>> = (1..n).map(|_| vec![t("title")]).collect();
        rows.push(vec![t("Name"), t("Code")]);
        for i in 0..4 {
            if gaps.contains(&i) {
                rows.push(vec![]);
            }
            rows.push(vec![t("x"), t("y")]);
        }
        support::sheet(workbooks::one_sheet(rows))
    };
    let case =
        |n: usize, gaps: &[usize]| left_out(&header_on(n, gaps), Some(u32::try_from(n).unwrap()));
    assert_eq!(
        case(2, &[]).as_deref(),
        Some("Row 1 above the header is not imported")
    );
    assert_eq!(
        case(1, &[1, 2, 3]).as_deref(),
        Some("3 empty rows are not imported")
    );
    assert_eq!(
        case(1, &[2]).as_deref(),
        Some("1 empty row is not imported")
    );
    assert_eq!(
        case(3, &[2]).as_deref(),
        Some("Rows 1–2 above the header and 1 empty row are not imported")
    );
}

fn all_bad() -> (Vec<u8>, Vec<ColumnChoice>) {
    let rows = (0..40)
        .map(|i| vec![t(&format!("S{i}")), t("n/a")])
        .collect();
    let whole = ColumnChoice {
        position: 1,
        col_type: Some("Whole number".into()),
        ..Default::default()
    };
    (workbooks::table(&["Name", "Rating"], rows), vec![whole])
}

/// Scenario: No row fits a new table
#[tokio::test]
#[serial]
async fn no_row_fits_a_new_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let (bytes, columns) = all_bad();
        let review = review_of(&request, bytes, columns).await;
        assert_eq!(
            review.preview.counts_text,
            "No rows would be added; all 40 would go to Rows to fix."
        );
        assert_eq!(
            review.preview.button_label,
            "Create the table and send 40 rows to Rows to fix"
        );
    })
    .await;
}

/// Scenario: I cancel
#[tokio::test]
#[serial]
async fn i_cancel() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(5))
            .await
            .unwrap();
        let choices = ImportChoices {
            module_id: Some(1),
            ..Default::default()
        };
        for _ in 0..3 {
            support::review(&request, &auth, &up.id, &choices).await;
        }
        // Nothing was created or changed by the previews.
        let tables: i64 = count(&ctx, "SELECT count(*) FROM tables").await;
        let runtime: i64 = count(
            &ctx,
            "SELECT count(*) FROM pg_tables WHERE schemaname = 'data'",
        )
        .await;
        let lines: i64 = count(&ctx, "SELECT count(*) FROM imports").await;
        assert_eq!((tables, runtime, lines), (0, 0, 0));
        // And the first record gets the number it would have got anyway.
        let line = support::start(&request, &auth, &up.id, &choices, &[])
            .await
            .unwrap();
        let first: i64 = count(
            &ctx,
            &format!("SELECT min(id) FROM data.t_{}", line.table_id.unwrap()),
        )
        .await;
        assert_eq!(first, 1);
    })
    .await;
}

async fn count(ctx: &loco_rs::app::AppContext, sql: &str) -> i64 {
    sea_orm::ConnectionTrait::query_one_raw(
        &ctx.db,
        sea_orm::Statement::from_string(sea_orm::DatabaseBackend::Postgres, sql.to_string()),
    )
    .await
    .unwrap()
    .unwrap()
    .try_get_by_index(0)
    .unwrap()
}

/// Products with codes P-101 to P-111, priced 100 to 1,100.
async fn eleven_products(request: &loco_rs::TestServer, auth: &super::existing::Auth) -> i64 {
    use featherbase::dtos::imports::ColumnChoice;
    let rows = (1..=11).map(|i| vec![t(&format!("P-1{i:02}")), C::Num(f64::from(i * 100))]).collect();
    let columns = vec![
        ColumnChoice { position: 0, key: Some(true), ..Default::default() },
        ColumnChoice { position: 1, col_type: Some("Number".into()), ..Default::default() },
    ];
    super::existing::new_table(request, auth, "products.xlsx", workbooks::table(&["Code", "Price"], rows), columns).await
}

/// 2 to add, 8 to update, 3 unchanged and 1 that doesn't fit.
fn several() -> Vec<u8> {
    let mut rows: Vec<Vec<C>> = (1..=8).map(|i| vec![t(&format!("P-1{i:02}")), C::Num(f64::from(i * 100 + 1))]).collect();
    rows.extend((9..=11).map(|i| vec![t(&format!("P-1{i:02}")), C::Num(f64::from(i * 100))]));
    rows.push(vec![t("Q-1"), C::Num(5.0)]);
    rows.push(vec![t("Q-2"), C::Num(6.0)]);
    rows.push(vec![t("Q-3"), t("abc")]);
    workbooks::table(&["Code", "Price"], rows)
}

/// Scenario: Several counts
#[tokio::test]
#[serial]
async fn several_counts() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = eleven_products(&request, &auth).await;
        let choices = super::existing::mode(table, "update_or_add");
        let (_, review) = super::existing::review(&request, &auth, "prices.xlsx", several(), &choices).await;
        assert_eq!(review.preview.counts_text, "2 will be added · 8 will be updated · 3 unchanged · 1 will go to Rows to fix");
        assert_eq!(review.preview.button_label, "Import 10 rows");
    })
    .await;
}

/// Scenario: Updates can't be undone
#[tokio::test]
#[serial]
async fn updates_cant_be_undone() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = eleven_products(&request, &auth).await;
        let choices = super::existing::mode(table, "update_or_add");
        let (_, review) = super::existing::review(&request, &auth, "prices.xlsx", several(), &choices).await;
        assert_eq!(review.preview.warning.as_deref(), Some("8 rows will be updated. Undo can't restore their old values."));
    })
    .await;
}

/// Scenario: No row fits an existing table
#[tokio::test]
#[serial]
async fn no_row_fits_an_existing_table() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let table = eleven_products(&request, &auth).await;
        let rows = (1..=10).map(|i| vec![t(&format!("P-1{i:02}")), t("abc")]).collect();
        let file = workbooks::table(&["Code", "Price"], rows);
        let (_, review) = super::existing::review(&request, &auth, "prices.xlsx", file, &super::existing::into(table, vec![])).await;
        assert_eq!(review.preview.counts_text, "No rows would be added or updated; all 10 would go to Rows to fix.");
        assert_eq!(review.preview.button_label, "Send 10 rows to Rows to fix");
    })
    .await;
}
