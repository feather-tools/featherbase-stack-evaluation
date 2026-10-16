import { ImportAddedRecordSchema } from '#database/schema'

/** A record an import added, so undo can remove it. */
export default class ImportAddedRecord extends ImportAddedRecordSchema {}
