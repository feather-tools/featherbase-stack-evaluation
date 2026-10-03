use featherbase::{app::App, dtos::imports::ImportChoices};
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{
    self,
    workbooks::{self, sheet, t, SheetSpec, C},
};

/// Scenario: A workbook with one sheet
#[tokio::test]
#[serial]
async fn a_workbook_with_one_sheet() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", workbooks::suppliers(40))
            .await
            .unwrap();
        // One sheet, already chosen: the next step is the header row.
        assert_eq!(up.sheets.len(), 1);
        assert_eq!(up.chosen_sheet.as_deref(), Some("Suppliers"));
        let review = support::review(&request, &auth, &up.id, &Default::default()).await;
        assert_eq!(review.sheet, "Suppliers");
        assert_eq!(review.header_row, Some(1));
        assert_eq!(review.first_rows.len(), 10);
    })
    .await;
}

/// Scenario: An .xls file, where .xls isn't read
#[tokio::test]
#[serial]
async fn an_xls_file_where_xls_isnt_read() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let refused = support::upload(&request, &auth, "suppliers.xls", workbooks::old_excel()).await.unwrap_err();
        assert_eq!(
            refused.1,
            "suppliers.xls is in the old Excel format. Open it in Excel, save it as .xlsx, and upload that."
        );
    })
    .await;
}

/// Scenario: A .csv file
#[tokio::test]
#[serial]
async fn a_csv_file() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let csv = "Name,Code,Rating\nAcme Traders,00042,4\nBharat Metals,SUP-007,5\n";
        let up = support::upload(&request, &auth, "suppliers.csv", csv.as_bytes().to_vec())
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        assert_eq!(review.header_row, Some(1));
        let names: Vec<&str> = review.columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["Name", "Code", "Rating"]);
        assert_eq!(
            review.columns[1].samples,
            ["00042", "SUP-007"],
            "every value is text; 00042 stays"
        );
        assert_eq!(review.columns[1].col_type, "Text");
    })
    .await;
}

/// VERIFY-2 K16: a CSV saved by Excel on Windows, in a comma-decimal
/// locale, or as "Unicode Text" reads like any other.
#[tokio::test]
#[serial]
async fn csv_files_from_excel_read_the_same() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let lines = [["Name", "Code", "City"], ["Café Noir", "00042", "Chennai"], ["Bharat; Metals", "SUP-007", "Pune"]];
        let joined = |sep: &str, quote_semicolons: bool| {
            lines
                .iter()
                .map(|l| {
                    l.iter()
                        .map(|v| if quote_semicolons && v.contains(';') { format!("\"{v}\"") } else { (*v).to_string() })
                        .collect::<Vec<_>>()
                        .join(sep)
                })
                .collect::<Vec<_>>()
                .join("\r\n")
        };
        let utf16 = |text: &str, big: bool| {
            let mut out = if big { vec![0xFE, 0xFF] } else { vec![0xFF, 0xFE] };
            for u in text.encode_utf16() {
                out.extend(if big { u.to_be_bytes() } else { u.to_le_bytes() });
            }
            out
        };
        let cp1252 = |text: &str| text.chars().map(|c| if c == 'é' { 0xE9 } else { c as u8 }).collect::<Vec<u8>>();
        let files: Vec<(&str, Vec<u8>)> = vec![
            ("utf8.csv", joined(",", true).into_bytes()),
            ("utf8-bom.csv", [&[0xEF, 0xBB, 0xBF][..], joined(",", true).as_bytes()].concat()),
            ("cp1252.csv", cp1252(&joined(",", true))),
            ("semicolon.csv", joined(";", true).into_bytes()),
            ("tab.csv", joined("\t", false).into_bytes()),
            ("utf16.csv", utf16(&joined("\t", false), false)),
            ("utf16-be.csv", utf16(&joined(",", true), true)),
        ];
        for (name, bytes) in files {
            let up = support::upload(&request, &auth, name, bytes).await.unwrap_or_else(|e| panic!("{name}: {e:?}"));
            let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
            let names: Vec<&str> = review.columns.iter().map(|c| c.name.as_str()).collect();
            assert_eq!(names, ["Name", "Code", "City"], "{name}");
            assert_eq!(review.columns[0].samples, ["Café Noir", "Bharat; Metals"], "{name}");
            assert_eq!(review.columns[1].samples, ["00042", "SUP-007"], "{name}");
        }
    })
    .await;
}

fn three_sheets(hidden_first: bool) -> Vec<u8> {
    let read_me = sheet(
        "Read me",
        vec![
            vec![t("Supplier list, exported")],
            vec![t("Ask Asha before editing")],
        ],
    );
    let suppliers = sheet(
        "Suppliers",
        vec![vec![t("Name"), t("Code")], vec![t("Acme"), t("SUP-001")]],
    );
    let archive = SheetSpec {
        hidden: true,
        ..sheet(
            "Archive",
            vec![vec![t("Name"), t("Code")], vec![t("Old Co"), t("SUP-900")]],
        )
    };
    if hidden_first {
        workbooks::xlsx(vec![archive, read_me, suppliers])
    } else {
        workbooks::xlsx(vec![read_me, suppliers, archive])
    }
}

/// Scenario: Several sheets
#[tokio::test]
#[serial]
async fn several_sheets() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        for hidden_first in [false, true] {
            let up = support::upload(
                &request,
                &auth,
                "suppliers.xlsx",
                three_sheets(hidden_first),
            )
            .await
            .unwrap();
            assert_eq!(
                up.chosen_sheet.as_deref(),
                Some("Suppliers"),
                "hidden first: {hidden_first}"
            );
            let archive = up.sheets.iter().find(|s| s.name == "Archive").unwrap();
            assert!(archive.hidden, "Archive is listed as hidden");
        }
    })
    .await;
}

/// Scenario: Only a one-column sheet
#[tokio::test]
#[serial]
async fn only_a_one_column_sheet() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let bytes = workbooks::xlsx(vec![
            sheet("Empty", vec![]),
            sheet("Notes", vec![vec![t("Call Acme")], vec![t("Check prices")]]),
        ]);
        let up = support::upload(&request, &auth, "notes.xlsx", bytes)
            .await
            .unwrap();
        assert_eq!(up.chosen_sheet.as_deref(), Some("Notes"));
    })
    .await;
}

/// Scenario: I choose another sheet
#[tokio::test]
#[serial]
async fn i_choose_another_sheet() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let up = support::upload(&request, &auth, "suppliers.xlsx", three_sheets(false))
            .await
            .unwrap();
        let choices = ImportChoices {
            sheet: Some("Archive".into()),
            ..Default::default()
        };
        let review = support::review(&request, &auth, &up.id, &choices).await;
        assert_eq!(review.sheet, "Archive");
        assert_eq!(review.columns[1].samples, ["SUP-900"]);
    })
    .await;
}

/// Scenario: Not a spreadsheet
#[tokio::test]
#[serial]
async fn not_a_spreadsheet() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let mut jpeg = vec![
            0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, b'J', b'F', b'I', b'F', 0x00,
        ];
        jpeg.extend((0..2000).map(|i| u8::try_from(i % 251).unwrap()));
        let refused = support::upload(&request, &auth, "photo.jpg", jpeg)
            .await
            .unwrap_err();
        assert_eq!(
            refused.1,
            "This file isn't a spreadsheet. Upload an .xlsx or .csv file."
        );
    })
    .await;
}

/// Scenario: A password-protected workbook
#[tokio::test]
#[serial]
async fn a_password_protected_workbook() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let refused = support::upload(&request, &auth, "locked.xlsx", workbooks::encrypted())
            .await
            .unwrap_err();
        assert_eq!(
            refused.1,
            "This workbook is password-protected. Remove the password in Excel and upload it again."
        );
    })
    .await;
}

/// Scenario: A sheet over the limit
#[tokio::test]
#[serial]
async fn a_sheet_over_the_limit() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = (0..50_001)
            .map(|i| vec![C::Num(f64::from(i)), t("x")])
            .collect();
        let up = support::upload(
            &request,
            &auth,
            "big.xlsx",
            workbooks::table(&["N", "X"], rows),
        )
        .await
        .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        assert!(
            review.blocking.contains(
                &"This sheet has 50,001 rows; the limit is 50,000 per import.".to_string()
            ),
            "{:?}",
            review.blocking
        );
        assert!(!review.can_import);
    })
    .await;
}

/// Scenario: Empty rows don't count towards the limit
#[tokio::test]
#[serial]
async fn empty_rows_dont_count_towards_the_limit() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let rows = (0..50_000)
            .map(|i| vec![C::Num(f64::from(i)), t("x")])
            .collect();
        let bytes = workbooks::with_styled_empty_rows(workbooks::table(&["N", "X"], rows), 200);
        let up = support::upload(&request, &auth, "big.xlsx", bytes)
            .await
            .unwrap();
        let review = support::review(&request, &auth, &up.id, &ImportChoices::default()).await;
        assert!(review.can_import, "{:?}", review.blocking);
        assert_eq!(review.preview.counts_text, "50,000 will be added");
    })
    .await;
}

/// Scenario: A file over 50 MB
#[tokio::test]
#[serial]
async fn a_file_over_50_mb() {
    request::<App, _, _>(|request, ctx| async move {
        seed::<App>(&ctx).await.unwrap();
        let auth = support::siraj(&request).await;
        let refused = support::upload(&request, &auth, "huge.xlsx", vec![b'x'; 60 * 1024 * 1024])
            .await
            .unwrap_err();
        assert_eq!(refused.1, "This file is larger than 50 MB.");
    })
    .await;
}
