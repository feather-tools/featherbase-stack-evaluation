//! Design review item 12: one key normalisation. Uniqueness is held by a
//! hidden k_<id> column written from `normalise_key`, so every character of
//! the whitespace class, and Turkish İ, behave the same in Rust and in the
//! database's unique index.

use featherbase::{
    app::App,
    models::{
        records::{self, RowWrite, SaveNote, SaveResult},
        table_design::{self, NewColumn},
    },
    spreadsheet::cell_values::{keys::normalise_key, ColumnSpec, ColumnType, Value},
};
use loco_rs::testing::prelude::*;
use sea_orm::{ConnectionTrait, TransactionTrait};
use serial_test::serial;

/// The spaces a key ignores, listed here independently of the code's own
/// list, so dropping one from the code turns this test red.
const SPACES: [char; 26] = [
    '\u{0020}', '\u{0009}', '\u{000A}', '\u{000B}', '\u{000C}', '\u{000D}', // ASCII
    '\u{00A0}', // no-break space
    '\u{1680}', '\u{2000}', '\u{2001}', '\u{2002}', '\u{2003}', '\u{2004}', '\u{2005}', '\u{2006}',
    '\u{2007}', '\u{2008}', '\u{2009}', '\u{200A}', '\u{200B}', '\u{2028}', '\u{2029}', '\u{202F}',
    '\u{205F}', '\u{3000}', '\u{FEFF}',
];

#[test]
fn every_key_space_is_removed_and_letter_case_ignored() {
    for ch in &SPACES {
        assert_eq!(
            normalise_key(&format!("P{ch}101")),
            "p101",
            "U+{:04X}",
            u32::from(*ch)
        );
    }
    assert_eq!(normalise_key("İSTANBUL"), normalise_key("i̇stanbul"));
    assert_ne!(normalise_key("P-101"), normalise_key("P101"));
}

#[tokio::test]
#[serial]
async fn the_unique_index_agrees_with_normalise_key() {
    let boot = boot_test::<App>().await.unwrap();
    seed::<App>(&boot.app_context).await.unwrap();
    let db = &boot.app_context.db;
    let txn = db.begin().await.unwrap();
    let table = table_design::create_table(
        &txn,
        1,
        1,
        "Purchasing",
        "Parts",
        &[NewColumn {
            name: "Code".into(),
            spec: ColumnSpec::of(ColumnType::Text),
            required: true,
            unique: true,
            key: true,
            display: true,
        }],
    )
    .await
    .unwrap();
    let note = SaveNote {
        actor: 1,
        note: None,
    };
    let add = |s: &str| RowWrite::Add(vec![Some(Value::Text(s.to_string()))]);
    let first = records::save(&txn, &table, &[add("P101"), add("İX")], &note)
        .await
        .unwrap();
    assert!(first.iter().all(|r| matches!(r, SaveResult::Saved { .. })));
    let mut variants: Vec<RowWrite> = SPACES.iter().map(|ch| add(&format!("p{ch}101"))).collect();
    variants.push(add("i̇x"));
    for write in variants {
        let result = records::save(&txn, &table, std::slice::from_ref(&write), &note)
            .await
            .unwrap();
        assert!(
            matches!(&result[0], SaveResult::Refused(p) if p[0].reason.to_string() == "already exists"),
            "{write:?}"
        );
    }
    // The index itself, not just the check: write the hidden key directly.
    let clash = txn
        .execute_unprepared(&format!(
            "INSERT INTO data.t_{t} (c_{c}, k_{c}) VALUES ('anything', '{k}')",
            t = table.table.id,
            c = table.columns[0].id,
            k = normalise_key("P\u{2009}101")
        ))
        .await;
    assert!(clash.is_err(), "the unique index holds normalised keys");
}
