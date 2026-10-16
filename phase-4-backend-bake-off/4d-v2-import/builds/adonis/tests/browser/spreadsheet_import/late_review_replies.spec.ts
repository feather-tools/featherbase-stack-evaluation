/**
 * design.md [R6], not a scenario of its own (G4 of checkpoint 2): a review
 * reply that arrives after a newer change is never shown, so a late reply
 * can't undo my latest choice.
 */
import { test } from '@japa/runner'
import { resetState } from '#tests/support/state'
import { letCreateTables, makeModule, makeUser } from '#tests/support/people'
import { startWorker, stopWorker } from '#tests/support/worker'
import { uploadFile } from '#tests/support/imports'
import { buildSheet } from '#tests/support/workbook_builder'

test.group('The import wizard: late review replies', (group) => {
  group.each.setup(async () => {
    await resetState()
    await startWorker()
    return () => stopWorker()
  })

  test('a late reply to an older change is dropped', async ({ visit, browserContext, assert }) => {
    const siraj = await makeUser('Siraj')
    const purchasing = await makeModule('Purchasing')
    await letCreateTables(siraj, purchasing)
    await browserContext.loginAs(siraj)
    const page = await visit(`/modules/${purchasing.id}/import`)
    await uploadFile(
      page,
      'suppliers.xlsx',
      buildSheet([
        ['Name', 'Rating'],
        ['Acme', 4],
        ['Kovai', 'n/a'],
        ['Zen', 5],
      ])
    )
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    const type = page.getByRole('group', { name: 'Rating' }).getByLabel('Type')
    const card = page.getByRole('group', { name: 'Rating' })
    await card.getByText('Mostly whole numbers').waitFor()

    // The reply to the first change (Text) is held back until the reply to
    // the second (Number) has been shown.
    let releaseFirst!: () => void
    const firstHeld = new Promise<void>((resolve) => (releaseFirst = resolve))
    let secondShown!: () => void
    const secondDone = new Promise<void>((resolve) => (secondShown = resolve))
    await page.route('**/imports/review', async (route) => {
      const body = route.request().postDataJSON()
      const chosen = body?.draft?.columns?.['2']?.type
      const response = await route.fetch()
      if (chosen === 'text') {
        await firstHeld
        await route.fulfill({ response }).catch(() => {})
        return
      }
      await route.fulfill({ response })
      if (chosen === 'number') secondShown()
    })

    await type.selectOption('Text')
    await type.selectOption('Number')
    await secondDone
    // Number: "n/a" doesn't fit. Text would fit all three.
    await card.getByText("1 of 3 don't fit").waitFor()
    releaseFirst()
    await page.waitForTimeout(500)
    assert.isTrue(await card.getByText("1 of 3 don't fit").isVisible())
    assert.isFalse(await card.getByText('all 3 fit').isVisible())
  })
})
