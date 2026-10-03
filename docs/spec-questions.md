# Spec questions (Loco build)

Questions met while designing or building, each with the answer this build
uses. Settled ones say by which decision.

## L1. Which preview does "N more rows went to Rows to fix" compare with? — settled (V10)
The import stores the set of row numbers the preview sent to Rows to fix
(sent by the SPA when I press Import, from the preview on screen). "N more"
counts rows now going to Rows to fix that aren't in that set.

## L2. What does a crashed import say? — settled (V10)
"Interrupted" with "The server stopped during the import. Nothing was saved."
and "Run again". A forced or other error shows its own reason.

## L3. Which time zone shows a Date & time value? — settled (V10)
The viewer's time zone (profile, else browser). Order and precision come from
the cell's format (V8).

## L4. How do people get accounts? — settled (V10)
Seeded users (Siraj as admin, Asha, Sam, Ravi) plus a `cargo loco task` to add
more. No add-users screen; Loco's public registration is removed.

## L5. .xls test files — superseded (V9 revised)
This build refuses .xls. The only .xls test is the refusal, using a CFB file
with no `EncryptedPackage` stream.

## L6. Fixing a row while an import into its table runs — settled (V10, spec 80c8cec)
Allowed; the save waits up to about 3 s, then answers "An import into <table>
is running; try again in a moment." and keeps the edit.
