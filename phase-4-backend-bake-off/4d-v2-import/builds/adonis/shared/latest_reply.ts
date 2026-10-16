/**
 * [R6] Hands out increasing numbers for the requests a page sends, and says
 * whether a reply still answers the latest one. A reply to an older request
 * is dropped, even when it arrives after a newer reply.
 */
export function latestReplies() {
  let latest = 0
  return {
    /** The number for the next request. */
    next: () => ++latest,
    /** Whether the reply to request `n` answers the latest request. */
    isLatest: (n: number) => n === latest,
  }
}
