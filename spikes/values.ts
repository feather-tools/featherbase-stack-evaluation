// Spike: phone tidying, Excel serial -> instant in a time zone, decimal exactness.
import { parsePhoneNumberFromString } from 'libphonenumber-js/max'
import { TZDate } from '@date-fns/tz'
import Decimal from 'decimal.js'

console.log('=== phones')
for (const [raw, country] of [
  ['044-2345 6789', 'IN'], ['044-2345 6789', 'LK'], ['+91 98000 40001', 'IN'],
  ['9800040002', 'IN'], ['12', 'IN'], ['(044) 2345-6789', 'IN'],
] as const) {
  const p = parsePhoneNumberFromString(raw, country)
  console.log(raw.padEnd(18), country, '->', p ? `${p.formatInternational()} valid=${p.isValid()} possible=${p.isPossible()}` : 'no parse')
}

console.log('=== excel serial -> wall clock -> instant')
const serialToParts = (serial: number) => {
  // 1900 date system; serial 60 is Excel's fictional 29 Feb 1900.
  const ms = Math.round(serial * 86_400_000) // round float noise to the millisecond
  const epoch = Date.UTC(1899, 11, 30)
  const shifted = serial < 61 ? ms + 86_400_000 : ms
  const d = new Date(epoch + shifted)
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()] as const
}
for (const s of [45457.40633391204, 46082.38541666551, 45457]) {
  const p = serialToParts(s)
  const ist = new TZDate(p[0], p[1], p[2], p[3], p[4], p[5], p[6], 'Asia/Kolkata')
  const utc = new TZDate(p[0], p[1], p[2], p[3], p[4], p[5], p[6], 'UTC')
  console.log(s, 'parts', p.join(','), 'IST instant', new Date(ist.getTime()).toISOString(), 'UTC instant', new Date(utc.getTime()).toISOString())
}
// DST gap check: 2026-03-08 02:30 does not exist in New York
const gap = new TZDate(2026, 2, 8, 2, 30, 0, 0, 'America/New_York')
console.log('NY gap 02:30 ->', new Date(gap.getTime()).toISOString())

console.log('=== decimals: Excel 15 significant digits, held exactly')
for (const v of [0.30000000000000004, 12.345, 1.23e-16, 0.07, 1234.5, 123456789012345678]) {
  const d = new Decimal(v.toPrecision(15))
  console.log(v, '->', d.toString(), 'fixed', d.toFixed(), 'x100', d.times(100).toString(), 'dp', d.decimalPlaces())
}
console.log('round half away from zero 2.5,3.5,4.25 ->', [2.5, 3.5, 4.25].map(x => new Decimal(x).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toString()))
