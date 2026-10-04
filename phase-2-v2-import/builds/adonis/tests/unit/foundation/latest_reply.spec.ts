/**
 * design.md [R6] (G4 of checkpoint 2): the rule the import wizard uses to
 * drop late review replies. The browser side is
 * tests/browser/spreadsheet_import/late_review_replies.spec.ts.
 */
import { test } from '@japa/runner'
import { latestReplies } from '#shared/latest_reply'

test.group('Late review replies', () => {
  test('R6: a reply to an older request is dropped, even when it arrives last', ({ assert }) => {
    const replies = latestReplies()
    const first = replies.next()
    const second = replies.next()
    assert.isTrue(replies.isLatest(second))
    assert.isFalse(replies.isLatest(first))
    const third = replies.next()
    assert.isFalse(replies.isLatest(second))
    assert.isTrue(replies.isLatest(third))
  })
})
