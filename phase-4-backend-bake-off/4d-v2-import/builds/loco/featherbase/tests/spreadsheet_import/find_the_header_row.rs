use featherbase::{
    app::App,
    dtos::imports::{HeaderChoice, ImportChoices},
    models::spreadsheet_import::{header, plan},
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{
    self,
    workbooks::{self, t, C},
};

/// Scenario: Header on row 1
#[test]
fn header_on_row_1() {
    let sheet = support::sheet(workbooks::table(
        &["Supplier name", "Code", "City"],
        vec![
            vec![t("Acme Traders"), t("SUP-001"), t("Chennai")],
            vec![t("Bharat Metals"), t("SUP-002"), t("Mumbai")],
        ],
    ));
    let header_row = header::find(&sheet);
    assert_eq!(header_row, Some(1));
    assert_eq!(
        header::names(&sheet, header_row),
        vec!["Supplier name", "Code", "City"]
    );
    let data: Vec<u32> = plan::data_rows(&sheet, header_row)
        .iter()
        .map(|r| r.number)
        .collect();
    assert_eq!(data, vec![2, 3]);
}

fn titled() -> Vec<u8> {
    workbooks::one_sheet(vec![
        vec![t("Supplier list 2026")],
        vec![],
        vec![t("Supplier name"), t("Code"), t("City")],
        vec![t("Acme Traders"), t("SUP-001"), t("Chennai")],
        vec![t("Bharat Metals"), t("SUP-002"), t("Mumbai")],
        vec![t("Kovai Tools"), t("SUP-003"), t("Pune")],
    ])
}

/// Scenario: A title above the header
#[test]
fn a_title_above_the_header() {
    let sheet = support::sheet(titled());
    assert_eq!(header::find(&sheet), Some(3));
}

async fn review_of(
    request: &loco_rs::TestServer,
    bytes: Vec<u8>,
    choices: ImportChoices,
) -> featherbase::dtos::imports::Review {
    let auth = support::siraj(request).await;
    let up = support::upload(request, &auth, "suppliers.xlsx", bytes)
        .await
        .unwrap();
    support::review(request, &auth, &up.id, &choices).await
}

/// Scenario: I pick another row
#[tokio::test]
#[serial]
async fn i_pick_another_row() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let choices = ImportChoices {
            header: Some(HeaderChoice::Row { row: 4 }),
            ..Default::default()
        };
        let review = review_of(&request, titled(), choices).await;
        assert_eq!(review.header_row, Some(4));
        assert_eq!(review.columns[0].name, "Acme Traders");
        assert_eq!(
            review.preview.left_out.as_deref(),
            Some("Rows 1–3 above the header are not imported")
        );
        assert_eq!(review.preview.will_add, 2);
    })
    .await;
}

/// Scenario: No header row
#[tokio::test]
#[serial]
async fn no_header_row() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let bytes = workbooks::one_sheet(vec![
            vec![t("Acme"), C::Num(4.0)],
            vec![t("Bharat"), C::Num(5.0)],
        ]);
        let choices = ImportChoices {
            header: Some(HeaderChoice::NoHeader),
            ..Default::default()
        };
        let review = review_of(&request, bytes, choices).await;
        let names: Vec<&str> = review.columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["Column 1", "Column 2"]);
        assert_eq!(review.columns[0].samples[0], "Acme", "row 1 is data");
        assert_eq!(review.preview.will_add, 2);
    })
    .await;
}

/// Scenario: Blank or repeated headers
#[test]
fn blank_or_repeated_headers() {
    let sheet = support::sheet(workbooks::one_sheet(vec![
        vec![t("Name"), C::Blank, t("Name")],
        vec![t("a"), t("b"), t("c")],
    ]));
    assert_eq!(
        header::names(&sheet, Some(1)),
        ["Name", "Column 2", "Name (2)"]
    );
}
