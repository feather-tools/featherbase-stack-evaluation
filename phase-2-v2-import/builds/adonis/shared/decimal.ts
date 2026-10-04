/**
 * Exact decimal arithmetic for stored numbers. Values never pass through
 * JavaScript floats once read; strings are always plain (no exponent).
 */
import { Decimal as DecimalJs } from 'decimal.js'

export const Decimal = DecimalJs.clone({
  precision: 100,
  rounding: DecimalJs.ROUND_HALF_UP, // half away from zero, as Excel rounds
  toExpNeg: -9e15,
  toExpPos: 9e15,
})
export type Decimal = InstanceType<typeof Decimal>
