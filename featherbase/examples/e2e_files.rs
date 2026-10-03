//! Writes the browser suite's files (frontend/e2e/files/, gitignored) from
//! the same generators the server tests use.
//!   cargo run --example e2e_files -- <dir>
#![allow(dead_code)]

#[path = "../tests/support/workbooks.rs"]
mod workbooks;

use workbooks::{t, C};

fn main() {
    let dir = std::env::args().nth(1).unwrap_or_else(|| "frontend/e2e/files".into());
    std::fs::create_dir_all(&dir).expect("create the files folder");
    let write = |name: &str, bytes: Vec<u8>| {
        std::fs::write(format!("{dir}/{name}"), bytes).expect("write a file");
    };
    // Slice 1: a clean 40-row suppliers list.
    write("suppliers.xlsx", workbooks::suppliers(40));
    // VERIFY-4 K29: a row with two bad cells (a blank required Name and
    // "n/a" in Rating), fixed one cell at a time.
    let two_bad = (2..=6)
        .map(|r: u32| {
            if r == 3 {
                vec![C::Blank, t("n/a")]
            } else {
                vec![t(&format!("Vendor {r}")), C::Num(f64::from(r))]
            }
        })
        .collect();
    write("two-bad.xlsx", workbooks::table(&["Name", "Rating"], two_bad));
    // Slice 7: 50,000 rows.
    write("big.xlsx", workbooks::suppliers(50_000));
    // Slice 4: "n/a" ratings in rows 17 and 31 and a blank name in row 25.
    let rows = (2..=41)
        .map(|row: u32| {
            let name = if row == 25 { C::Blank } else { t(&format!("Supplier {row}")) };
            let rating = if row == 17 || row == 31 { t("n/a") } else { C::Num(f64::from(row % 5 + 1)) };
            vec![name, t(&format!("SUP-{row:03}")), rating, t(["Chennai", "Mumbai"][row as usize % 2])]
        })
        .collect();
    // VERIFY-2 K16: Excel's CSV on Windows in a comma-decimal locale:
    // Windows-1252, separated by semicolons.
    let csv = "Name;Code;City\r\nCafé Noir;00042;Chennai\r\nBharat Metals;SUP-007;Pune\r\n";
    write("windows.csv", csv.chars().map(|c| if c == 'é' { 0xE9 } else { c as u8 }).collect());
    // Slice 5: Products, then a price list updating them (P-104's Discount
    // blank), then suppliers whose City has options and more with "Pune".
    let products = (1..=10)
        .map(|i: u32| vec![t(&format!("P-1{i:02}")), t(&format!("Part {i}")), C::Num(f64::from(i * 100)), C::Num(5.0)])
        .collect();
    write("products.xlsx", workbooks::table(&["Code", "Name", "Price", "Discount"], products));
    let prices = (1..=10)
        .map(|i: u32| {
            let discount = if i == 4 { C::Blank } else { C::Num(5.0) };
            vec![t(&format!("P-1{i:02}")), C::Num(f64::from(i * 100 + 50)), discount]
        })
        .collect();
    write("prices.xlsx", workbooks::table(&["Code", "Price", "Discount"], prices));
    let cities = (1..=20)
        .map(|i: u32| vec![t(&format!("Vendor {i}")), t(["Chennai", "Mumbai"][i as usize % 2])])
        .collect();
    write("vendors.xlsx", workbooks::table(&["Name", "City"], cities));
    let more = (21..=24)
        .map(|i: u32| vec![t(&format!("Vendor {i}")), t(if i.is_multiple_of(2) { "Pune" } else { "Chennai" })])
        .collect();
    write("more-vendors.xlsx", workbooks::table(&["Name", "City"], more));
    write("problems.xlsx", workbooks::table(&["Supplier name", "Code", "Rating", "City"], rows));
}
