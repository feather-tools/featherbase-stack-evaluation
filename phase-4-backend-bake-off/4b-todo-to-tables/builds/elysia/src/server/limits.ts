// The largest request accepted: an import of 50,000 rows fits well within it.
export const MAX_REQUEST_BYTES = 64 * 1024 * 1024
export const tooLargeMessage = 'The request is too large: at most 64 MB'
