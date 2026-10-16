import { describe, expect, test } from 'bun:test'
import { readAll, readCase } from '../reading'

describe('Email, URL and Phone', () => {
  describe('Each email, URL and phone case', () => {
    test('Email: a@acme.in is stored a@acme.in', () => expect(readCase('email', 'a@acme.in').stored).toBe('a@acme.in'))
    test("Email: kovai@ doesn't fit", () => expect(readCase('email', 'kovai@')).toEqual({ stored: "doesn't fit", reason: "isn't an email address" }))
    test('URL: https://acme.in is stored https://acme.in', () => expect(readCase('url', 'https://acme.in').stored).toBe('https://acme.in'))
    test('URL: acme.in is stored https://acme.in', () => expect(readCase('url', 'acme.in').stored).toBe('https://acme.in'))
    test('Phone: +91 98000 40001 is stored +91 98000 40001', () => expect(readCase('phone', '+91 98000 40001').stored).toBe('+91 98000 40001'))
    test('Phone: 044-2345 6789 is stored +91 44 2345 6789, when my country is India', () => expect(readCase('phone', '044-2345 6789').stored).toBe('+91 44 2345 6789'))
    test('Phone: 9800040001 is stored +91 98000 40001, when my country is India', () => expect(readCase('phone', '9800040001').stored).toBe('+91 98000 40001'))
    test("Phone: 12 doesn't fit", () => expect(readCase('phone', '12')).toEqual({ stored: "doesn't fit", reason: "isn't a phone number" }))
  })

  test("I'm told what was completed", () => {
    const links = readAll('url', [...Array(14).fill('acme.in'), 'https://kovai.in'])
    expect(links.notes).toContainEqual({ kind: 'https', count: 14 })
    const phones = readAll('phone', [...Array(6).fill('044-2345 6789'), '+91 98000 40001'])
    expect(phones.notes).toContainEqual({ kind: 'phones', count: 6 })
  })

  test('I keep links as written', () => {
    expect(readCase('url', 'acme.in', { reading: { keepLinks: true } }).stored).toBe('acme.in')
  })

  test('I see the phone country', () => {
    expect(readAll('phone', ['044-2345 6789']).notes).toContainEqual({ kind: 'phoneCountry', country: 'IN' })
  })

  test('I change the country', () => {
    expect(readCase('phone', '044-2345 6789', { reading: { phoneCountry: 'LK' } }).stored).toBe('+94 44 2345 6789')
  })

  test('I keep phone numbers as written', () => {
    expect(readCase('phone', '044-2345 6789', { reading: { keepPhones: true } }).stored).toBe('044-2345 6789')
  })
})

describe('Email, URL and Phone', () => {
  describe("I'm told what was completed", () => test("the review's sentences", async () => {
    const { noteView } = await import('../../src/shared/wording')
    expect(noteView({ kind: 'https', count: 14 })).toEqual({ kind: 'https', text: 'https:// added to 14 links', action: 'Keep as written' })
    expect(noteView({ kind: 'phones', count: 6 })).toEqual({ kind: 'phones', text: '6 phone numbers tidied', action: 'Keep as written' })
  }))
  describe('I see the phone country', () => test('the review\'s sentence', async () => {
    const { noteView } = await import('../../src/shared/wording')
    const { callingCode } = await import('../../src/server/cells/phones')
    expect(noteView({ kind: 'phoneCountry', country: 'IN' }, callingCode)).toEqual({ kind: 'phoneCountry', text: 'Phones without a code read as India (+91)', action: 'Change' })
  }))
})
