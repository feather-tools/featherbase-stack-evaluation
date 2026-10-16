//! Spreadsheet import: bring rows from a file into a new or existing table.
//!
//! Callers see four things: [`review`] (everything chosen for me plus my
//! overrides, every cell read, the preview), [`start`], the job [`run`], and
//! [`line_view`] for a history line. Parse → header → map → check → preview
//! → apply happen inside; the preview and the run share one planner.

pub mod destination;
pub mod header;
pub mod history;
pub mod links;
pub mod plan;
pub mod review;
pub mod run;
pub mod sheets;
pub mod suggest;
pub mod undo;

pub use review::review;
pub use run::{line_view, run, start};
