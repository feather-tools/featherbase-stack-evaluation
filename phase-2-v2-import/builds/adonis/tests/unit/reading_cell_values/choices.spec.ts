import { test } from '@japa/runner'
import { column, readColumn, readOne } from '#tests/support/read_cells'

const city = column('single_choice', { id: 1, name: 'City', options: ['Chennai', 'Mumbai'] })
const colours = column('multiple_choice', {
  id: 2,
  name: 'Colours',
  options: ['Red', 'Blue', 'Green'],
})

test.group('Reading cell values: Choices', () => {
  test('Each choice case')
    .with([
      { column: city, cell: 'Chennai', stored: 'Chennai' },
      { column: city, cell: 'chennai', stored: 'Chennai' },
      { column: colours, cell: 'Red, Blue', stored: ['Red', 'Blue'] },
      { column: city, cell: 'Pune', reason: "isn't one of the options" },
    ])
    .run(({ assert }, c) => {
      const result = readOne(c.column, c.cell)
      if ('reason' in c) assert.deepEqual(result, { fits: false, reason: c.reason })
      else assert.deepEqual(result.fits && result.stored, c.stored)
    })

  const spellings = [...Array(9).fill('Chennai'), 'chennai', 'chennai', 'Mumbai']

  test("I'm told about merged spellings", ({ assert }) => {
    const { reading, results } = readColumn(column('single_choice', { name: 'City' }), spellings)
    const note = reading.notes.find((n) => n.kind === 'merged_spellings')
    assert.equal(note?.text, 'chennai and Chennai merged as Chennai')
    assert.equal(note?.action?.label, 'Keep them apart')
    assert.deepEqual(reading.options, ['Chennai', 'Mumbai'])
    assert.equal(results[9].fits && results[9].stored, 'Chennai')
  })

  test('I keep spellings apart', ({ assert }) => {
    const { reading, results } = readColumn(column('single_choice', { name: 'City' }), spellings, {
      overrides: { keepAsWritten: ['spellings'] },
    })
    assert.deepEqual(reading.options, ['Chennai', 'chennai', 'Mumbai'])
    assert.equal(results[9].fits && results[9].stored, 'chennai')
  })
})
