import { describe, expect, test } from 'bun:test'
import { readAll, readCase } from '../reading'

const cities = { settings: { options: ['Chennai', 'Mumbai'] }, isNew: false }
const colours = { settings: { options: ['Red', 'Blue', 'Green'] }, isNew: false }

describe('Choices', () => {
  describe('Each choice case', () => {
    test('Single choice: Chennai is stored Chennai', () => expect(readCase('single_choice', 'Chennai', cities).stored).toBe('Chennai'))
    test('Single choice: chennai is stored Chennai', () => expect(readCase('single_choice', 'chennai', cities).stored).toBe('Chennai'))
    test('Multiple choice: Red, Blue is stored Red and Blue', () => expect(readCase('multiple_choice', 'Red, Blue', colours).stored).toEqual(['Red', 'Blue']))
    test("Single choice: Pune, not an option, doesn't fit", () =>
      expect(readCase('single_choice', 'Pune', cities)).toEqual({ stored: "doesn't fit", reason: "isn't one of the options" }))
  })

  const city = () => [...Array(9).fill('Chennai'), 'chennai', 'chennai', 'Mumbai']

  test("I'm told about merged spellings", () => {
    const r = readAll('single_choice', city())
    expect(r.settings.options).toEqual(['Chennai', 'Mumbai'])
    expect(r.notes).toContainEqual({ kind: 'merged', spellings: ['chennai'], as: 'Chennai' })
    expect(r.cases[9].stored).toBe('Chennai')
  })

  test('I keep spellings apart', () => {
    const r = readAll('single_choice', city(), { reading: { keepSpellingsApart: true } })
    expect(r.settings.options).toEqual(['Chennai', 'chennai', 'Mumbai'])
    expect(r.cases[9].stored).toBe('chennai')
  })
})

describe('Choices', () => {
  describe("I'm told about merged spellings", () => test("the review's sentence", async () => {
    const { noteView } = await import('../../src/shared/wording')
    expect(noteView({ kind: 'merged', spellings: ['chennai'], as: 'Chennai' })).toEqual({ kind: 'merged', text: 'chennai and Chennai merged as Chennai', action: 'Keep them apart' })
  }))
})
