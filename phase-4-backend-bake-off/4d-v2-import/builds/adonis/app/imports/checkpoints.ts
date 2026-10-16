/**
 * An internal seam of the import run: called after each batch is written.
 * Production does nothing; a test swaps it (app.container.swap) for one that
 * throws, to force a failure mid-import (design.md §5).
 */
export class ImportCheckpoints {
  async afterBatch(_importId: number, _processedRows: number): Promise<void> {}
}
