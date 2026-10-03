# Spec questions (Loco build)

Questions met while designing or building, each with the answer this build
uses until told otherwise. Decided under D85 unless marked open.

## L1. Which preview does "N more rows went to Rows to fix" compare with?
Nothing is stored for a preview, yet the summary must say how many more rows
went to Rows to fix than the preview showed.
**Answer:** the SPA sends the preview's "to fix" count when I press Import;
it is stored on the import line as `previewed_to_fix`, and the summary
compares the actual count with it. It only shapes a message, so trusting the
client's number is harmless.

## L2. What does a crashed import say?
"An interrupted import" covers a forced failure; a server that dies mid-import
also leaves an interrupted import, and the spec gives no reason text.
**Answer:** the line shows "Interrupted" with "The server stopped during the
import." and "Run again". A forced or other error shows the error's reason.

## L3. Which time zone shows a Date & time value?
V8 says the cell's format sets the display (order, precision). It doesn't say
in whose time zone the instant is shown.
**Answer:** the viewer's time zone (profile, else browser), as the import
history's times are.

## L4. How do people get accounts?
Sign-in and users are foundation only.
**Answer:** users are seeded (Siraj as admin, Asha, Sam, Ravi) with Loco's
seed fixtures; an admin can add users. Loco's public registration endpoint is
removed.

## L5. .xls test files
Tasks say test files are generated in code by the tests; no Rust crate writes
.xls.
**Answer:** test support has a minimal BIFF8 writer (cells, formats, sheets),
used only by tests.
