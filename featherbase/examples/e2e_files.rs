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
    write("problems.xlsx", workbooks::table(&["Supplier name", "Code", "Rating", "City"], rows));
}
