/*
|--------------------------------------------------------------------------
| Postgres value types
|--------------------------------------------------------------------------
|
| node-pg turns a `date` into a JavaScript Date at local midnight, which can
| shift the day. A Date column's value is the calendar date itself, so it is
| read as its "YYYY-MM-DD" text. Numerics already arrive as exact strings.
|
*/
import pg from 'pg'

const DATE = 1082
pg.types.setTypeParser(DATE, (value: string) => value)
