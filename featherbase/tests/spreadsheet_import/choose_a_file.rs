use featherbase::app::App;
use loco_rs::testing::prelude::*;
use serial_test::serial;

use crate::support::{self, workbooks};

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
