/**
 * Every message the spec quotes, written once (design.md §2.1).
 */
import { currencySymbol } from './currencies.js'
import type { DateOrder, Problem, Reason } from './types.js'

export const ORDER_NAMES: Record<DateOrder, string> = {
  dmy: 'day/month',
  mdy: 'month/day',
  ymd: 'year/month/day',
}

/** The reason part of "<column>: “<value>” <reason>" ("Reasons a value doesn't fit"). */
export function reasonText(reason: Reason): string {
  const p = reason.params ?? {}
  switch (reason.code) {
    case 'too_long':
      return 'is longer than 255 characters'
    case 'has_decimals':
      return 'has decimals'
    case 'not_whole_number':
      return "isn't a whole number"
    case 'not_number':
      return "isn't a number"
    case 'too_many_decimals':
      return `has more decimals than ${currencySymbol(String(p.currency))} allows`
    case 'not_percentage':
      return "isn't a percentage"
    case 'not_date':
      return "isn't a date"
    case 'not_date_in_order':
      return `isn't a date in ${ORDER_NAMES[p.order as DateOrder] ?? p.order} order`
    case 'not_yes_no':
      return "isn't yes or no"
    case 'not_option':
      return "isn't one of the options"
    case 'not_email':
      return "isn't an email address"
    case 'not_url':
      return "isn't a web address"
    case 'not_phone':
      return "isn't a phone number"
    case 'link_no_match':
    case 'key_no_match':
      return `matches no row in ${p.table}`
    case 'link_many_matches':
      return `matches more than one row in ${p.table}`
    case 'no_saved_value':
      return 'has no saved value'
    case 'excel_error':
      return 'is an Excel error'
    case 'other_currency':
      return `is in ${currencySymbol(String(p.found))}, not ${currencySymbol(String(p.expected))}`
    case 'blank':
      return 'is blank'
    case 'repeated_in_file':
      return `is also in row ${p.row}`
    case 'already_exists':
      return 'already exists'
    case 'unstorable_character':
      return "has a character that can't be stored"
  }
}

/** "Rating: “n/a” isn't a whole number", or "Supplier name: is blank" for a blank cell. */
export function describeProblem(problem: Problem): string {
  const reason = reasonText(problem.reason)
  if (problem.value === null || problem.value === '') return `${problem.column}: ${reason}`
  return `${problem.column}: “${problem.value}” ${reason}`
}

/** A row's problems, separated by "; ". */
export function describeProblems(problems: Problem[]): string {
  return problems.map(describeProblem).join('; ')
}

/** "<column>: <reason>", the preview's group heading, without the count. */
export function problemGroup(problem: Problem): string {
  return `${problem.column}: ${reasonText(problem.reason)}`
}

export function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
}

/** "Notes no longer exists in Products; start a new import." */
export function columnGone(column: string, table: string) {
  return `${column} no longer exists in ${table}; start a new import.`
}
