use featherbase::{
    app::App,
    dtos::{
        imports::{ColumnChoice, ImportChoices},
        tables::TableView,
    },
    spreadsheet::{
        cell_values::{ColumnSpec, ColumnType, ReadingChoices, Value},
        Cell,
    },
};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{
    self,
    workbooks::{self, t, C},
};

fn stored(kind: ColumnType, cell: &Cell, how: &ReadingChoices) -> Option<Value> {
    match featherbase::spreadsheet::cell_values::read(Some(cell), &ColumnSpec::of(kind), how, &featherbase::spreadsheet::cell_values::NoLinks) {
        featherbase::spreadsheet::cell_values::Reading::Fits { value, .. } => Some(value),
        _ => None,
    }
}

/// Scenario: Each email, URL and phone case
#[test]
fn each_email_url_and_phone_case() {
    let india = ReadingChoices {
        country: "IN".into(),
        ..ReadingChoices::default()
    };
    let text = |s: &str| Some(Value::Text(s.to_string()));
    let read = |kind, s: &str| stored(kind, &Cell::text(s), &india);
    assert_eq!(read(ColumnType::Email, "a@acme.in"), text("a@acme.in"));
    assert_eq!(read(ColumnType::Email, "kovai@"), None);
    assert_eq!(
        read(ColumnType::Url, "https://acme.in"),
        text("https://acme.in")
    );
    assert_eq!(read(ColumnType::Url, "acme.in"), text("https://acme.in"));
    assert_eq!(
        read(ColumnType::Phone, "+91 98000 40001"),
        text("+91 98000 40001")
    );
    assert_eq!(
        read(ColumnType::Phone, "044-2345 6789"),
        text("+91 44 2345 6789")
    );
    assert_eq!(
        read(ColumnType::Phone, "9800040001"),
        text("+91 98000 40001")
    );
    assert_eq!(read(ColumnType::Phone, "12"), None);
    // A phone number held as a number cell reads as its digits.
    let number = support::sheet(workbooks::one_sheet(vec![vec![C::Num(9_800_040_001.0)]]));
    assert_eq!(
        stored(ColumnType::Phone, number.rows[0].cell(0).unwrap(), &india),
        text("+91 98000 40001")
    );
}

fn contacts() -> Vec<u8> {
    let mut rows = Vec::new();
    for i in 0..20 {
        let web = if i < 14 {
            format!("site{i}.in")
        } else {
            format!("https://site{i}.in")
        };
        let phone = if i < 6 {
            format!("044-2345 67{i:02}")
        } else {
            format!("+91 98000 400{i:02}")
        };
        rows.push(vec![t(&web), t(&phone)]);
    }
    workbooks::table(&["Website", "Phone"], rows)
}

fn choices(columns: Vec<ColumnChoice>) -> ImportChoices {
    ImportChoices {
        module_id: Some(1),
        columns,
        ..Default::default()
    }
}

/// Scenario: I'm told what was completed
#[tokio::test]
#[serial]
async fn im_told_what_was_completed() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "contacts.xlsx", contacts())
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &choices(vec![])).await;
        let notes = |i: usize| review.columns[i].notes.clone();
        assert_eq!(review.columns[0].col_type, "URL");
        assert_eq!(review.columns[1].col_type, "Phone");
        assert!(
            notes(0)
                .iter()
                .any(|n| n.text == "https:// added to 14 links"
                    && n.action_label.as_deref() == Some("Keep as written")),
            "{:?}",
            notes(0)
        );
        assert!(
            notes(1).iter().any(|n| n.text == "6 phone numbers tidied"
                && n.action_label.as_deref() == Some("Keep as written")),
            "{:?}",
            notes(1)
        );
    })
    .await;
}

async fn imported_cells(
    request: &loco_rs::TestServer,
    file: Vec<u8>,
    columns: Vec<ColumnChoice>,
) -> Vec<Vec<String>> {
    let auth = support::siraj(request).await;
    let up = support::upload(request, &auth, "contacts.xlsx", file)
        .await
        .unwrap();
    let line = support::start(request, &auth, &up.id, &choices(columns), &[])
        .await
        .unwrap();
    assert_eq!(line.status, "done", "{line:?}");
    let table: TableView = request
        .get(&format!(
            "/api/tables/{}?page_size=100",
            line.table_id.unwrap()
        ))
        .add_header(auth.0.clone(), auth.1.clone())
        .await
        .json();
    table.records.into_iter().map(|r| r.cells).collect()
}

/// Scenario: I keep links as written
#[tokio::test]
#[serial]
async fn i_keep_links_as_written() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let file = workbooks::table(
            &["Website"],
            vec![
                vec![t("acme.in")],
                vec![t("https://kovai.in")],
                vec![t("site.in")],
            ],
        );
        let keep = ColumnChoice {
            position: 0,
            col_type: Some("URL".into()),
            keep_as_written: Some(true),
            ..Default::default()
        };
        let cells = imported_cells(&request, file, vec![keep]).await;
        assert_eq!(cells[0][0], "acme.in");
    })
    .await;
}

fn landline() -> Vec<u8> {
    workbooks::table(
        &["Phone"],
        vec![
            vec![t("044-2345 6789")],
            vec![t("044-2345 6790")],
            vec![t("+91 98000 40001")],
        ],
    )
}

/// Scenario: I see the phone country
#[tokio::test]
#[serial]
async fn i_see_the_phone_country() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "phones.xlsx", landline())
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &choices(vec![])).await;
        let phone = &review.columns[0];
        assert_eq!(phone.col_type, "Phone");
        assert!(
            phone
                .notes
                .iter()
                .any(|n| n.text == "Phones without a code read as India (+91)"
                    && n.action_label.as_deref() == Some("Change")),
            "{:?}",
            phone.notes
        );
    })
    .await;
}

/// Scenario: I change the country
#[tokio::test]
#[serial]
async fn i_change_the_country() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let lanka = ColumnChoice {
            position: 0,
            phone_country: Some("LK".into()),
            ..Default::default()
        };
        let cells = imported_cells(&request, landline(), vec![lanka]).await;
        assert_eq!(cells[0][0], "+94 44 2345 6789");
    })
    .await;
}

/// Scenario: I keep phone numbers as written
#[tokio::test]
#[serial]
async fn i_keep_phone_numbers_as_written() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let keep = ColumnChoice {
            position: 0,
            keep_as_written: Some(true),
            ..Default::default()
        };
        let cells = imported_cells(&request, landline(), vec![keep]).await;
        assert_eq!(cells[0][0], "044-2345 6789");
    })
    .await;
}
