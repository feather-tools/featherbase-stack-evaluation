// "Ignoring letter case and spaces" (Q18): lower case, every whitespace character removed.
// The SQL twin is fb_norm() in drizzle/0000_fb_norm.sql. The character list must stay identical;
// test/normalise.test.ts runs both over the same inputs.
const WHITESPACE = /[\t\n\u000b\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/g

export function normalise(value: string): string {
  // JS lower-cases "İ" to "i" + U+0307; Postgres (libc, en_US.UTF-8) gives plain "i".
  return value.replace(WHITESPACE, '').replace(/İ/g, 'i').toLowerCase()
}
