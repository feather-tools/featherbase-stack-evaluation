/**
 * Not a scenario: normalizeKey and the unique index's SQL expression must
 * agree [R11], or the app and the database would disagree on "already exists".
 */
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { normalizeKey, uniqueIndexExpression } from '#shared/keys'

test.group('Keys', () => {
  test('normalizeKey agrees with the unique index expression', async ({ assert }) => {
    const values = [
      'SUP-007',
      'sup-007',
      ' SUP 007 ',
      'Sup\t007',
      'SUP 007',
      'SUP 007',
      'SUP　-007',
      'a@Acme.IN',
      'Ünïcode Name',
      'line\nbreak',
    ]
    const expression = uniqueIndexExpression('v', 'text')
    for (const value of values) {
      const { rows } = await db.rawQuery(
        `SELECT ${expression} AS key FROM (SELECT ?::text AS v) t`,
        [value]
      )
      assert.equal(rows[0].key, normalizeKey(value, 'text'), JSON.stringify(value))
    }
  })
})
