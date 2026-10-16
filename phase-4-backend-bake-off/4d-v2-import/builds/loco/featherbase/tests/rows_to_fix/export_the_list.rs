use calamine::{Data, Reader, Xlsx};
use featherbase::{
    app::App,
    dtos::imports::ColumnChoice,
    models::_entities::{imports, rows_to_fix},
};
use loco_rs::testing::prelude::*;
use sea_orm::{ActiveModelTrait, ActiveValue::Set, EntityTrait};
use serial_test::serial;

use super::{column_id, edit, import, list, row, suppliers_with_problems};
use crate::support::{
    self,
    workbooks::{self, t, C},
};

async fn export(
    request: &loco_rs::TestServer,
    auth: &super::Auth,
    table: i64,
    query: &str,
) -> Vec<Vec<String>> {
    let response = request
        .get(&format!("/api/tables/{table}/rows-to-fix/export{query}"))
        .add_header(auth.0.clone(), auth.1.clone())
        .await;
    assert_eq!(response.status_code(), 200, "{}", response.text());
    let bytes = response.as_bytes().to_vec();
    let mut book: Xlsx<_> = Xlsx::new(std::io::Cursor::new(bytes)).unwrap();
    let name = book.sheet_names()[0].clone();
    let range = book.worksheet_range(&name).unwrap();
    range
        .rows()
        .map(|r| {
            r.iter()
                .map(|c| match c {
                    Data::Empty => String::new(),
                    other => other.to_string(),
                })
                .collect()
        })
        .collect()
}

/// Scenario: Export rows from one import
#[tokio::test]
#[serial]
async fn export_rows_from_one_import() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        // Row 17 has two problems: a bad rating and no name.
        let rows = (2..=12)
            .map(|r| {
                vec![
                    if r == 7 {
                        C::Blank
                    } else {
                        t(&format!("S{r}"))
                    },
                    if r == 7 || r == 9 {
                        t("n/a")
                    } else {
                        C::Num(3.0)
                    },
                ]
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
        let line = import(
            &request,
            &auth,
            "suppliers.xlsx",
            workbooks::table(&["Supplier name", "Rating"], rows),
            columns,
        )
        .await;
        let table = line.table_id.unwrap();
        let view = list(&request, &auth, table, "").await;
        edit(
            &request,
            &auth,
            &row(&view, 9),
            &[(column_id(&view, "Rating"), "three")],
        )
        .await;
        let sheet = export(&request, &auth, table, &format!("?import={}", line.id)).await;
        assert_eq!(sheet[0], ["Row", "Reason", "Supplier name", "Rating"]);
        assert_eq!(
            sheet[1],
            [
                "7",
                "Rating: “n/a” isn't a whole number; Supplier name: is blank",
                "",
                "n/a"
            ]
        );
        assert_eq!(
            sheet[2],
            ["9", "Rating: “three” isn't a whole number", "S9", "three"],
            "current values"
        );
    })
    .await;
}

/// Scenario: Export rows from several imports
#[tokio::test]
#[serial]
async fn export_rows_from_several_imports() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let (bytes, columns) = suppliers_with_problems();
        let line = import(&request, &auth, "suppliers.xlsx", bytes, columns).await;
        let table = line.table_id.unwrap();
        let other = imports::ActiveModel {
            table_id: Set(Some(table)),
            destination: Set("existing".into()),
            table_name: Set("Suppliers".into()),
            created_table: Set(false),
            original_key: Set("imports/x".into()),
            file_name: Set("vendors.csv".into()),
            status: Set("done".into()),
            created_by: Set(1),
            previewed_to_fix_rows: Set(serde_json::json!([])),
            total_rows: Set(1),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await
        .unwrap();
        let mut copy: rows_to_fix::ActiveModel = rows_to_fix::Entity::find()
            .one(&ctx.db)
            .await
            .unwrap()
            .unwrap()
            .into();
        copy.id = sea_orm::ActiveValue::NotSet;
        copy.import_id = Set(other.id);
        copy.insert(&ctx.db).await.unwrap();
        let sheet = export(&request, &auth, table, "").await;
        assert_eq!(
            sheet[0],
            [
                "Row",
                "File",
                "Reason",
                "Supplier name",
                "Code",
                "Rating",
                "City"
            ]
        );
        assert!(sheet.iter().any(|r| r[1] == "vendors.csv"));
        assert!(sheet.iter().any(|r| r[1] == "suppliers.xlsx"));
    })
    .await;
}

/// Scenario: Skipped columns in the export
#[tokio::test]
#[serial]
async fn skipped_columns_in_the_export() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = vec![
            vec![t("A"), t("n/a"), t("call back")],
            vec![t("B"), C::Num(4.0), t("ok")],
        ];
        let columns = vec![
            ColumnChoice {
                position: 1,
                col_type: Some("Whole number".into()),
                ..Default::default()
            },
            ColumnChoice {
                position: 2,
                skip: Some(true),
                ..Default::default()
            },
        ];
        let line = import(
            &request,
            &auth,
            "suppliers.xlsx",
            workbooks::table(&["Name", "Rating", "Notes"], rows),
            columns,
        )
        .await;
        let sheet = export(
            &request,
            &auth,
            line.table_id.unwrap(),
            &format!("?import={}", line.id),
        )
        .await;
        assert_eq!(sheet[0], ["Row", "Reason", "Name", "Rating", "Notes"]);
        assert_eq!(sheet[1][4], "call back", "the file's original value");
    })
    .await;
}

/// VERIFY-2 K18: numbers export as numbers (Excel doesn't flag "numbers
/// stored as text"), and an export with no matching rows still has the
/// columns.
#[tokio::test]
#[serial]
async fn numbers_export_as_numbers_and_an_empty_export_keeps_the_columns() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = vec![
            vec![C::Blank, C::Num(3.0), C::Num(12.5)],
            vec![t("S3"), C::Num(4.0), C::Num(3.5)],
        ];
        let columns = vec![
            ColumnChoice { position: 0, required: Some(true), ..Default::default() },
            ColumnChoice { position: 2, col_type: Some("Whole number".into()), ..Default::default() },
        ];
        let line = import(&request, &auth, "parts.xlsx", workbooks::table(&["Name", "Rating", "Qty"], rows), columns).await;
        let table = line.table_id.unwrap();
        let response = request
            .get(&format!("/api/tables/{table}/rows-to-fix/export?import={}", line.id))
            .add_header(auth.0.clone(), auth.1.clone())
            .await;
        let mut book: Xlsx<_> = Xlsx::new(std::io::Cursor::new(response.as_bytes().to_vec())).unwrap();
        let range = book.worksheet_range("Rows to fix").unwrap();
        let row3: Vec<Data> = range.rows().find(|r| r[0] == Data::Float(3.0)).expect("row 3").to_vec();
        assert_eq!(row3[2], Data::String("S3".into()));
        assert_eq!(row3[3], Data::Float(4.0), "Rating as a number");
        assert_eq!(row3[4], Data::Float(3.5), "Qty as the number the file holds");

        let empty = export(&request, &auth, table, "?problem=nothing").await;
        assert_eq!(empty, vec![vec!["Row", "File", "Reason", "Name", "Rating", "Qty"]]);
    })
    .await;
}
