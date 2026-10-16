import type { Locator } from 'playwright'

/**
 * Change 06: a task's actions (rename, priority, move, delete) are in its
 * "Task actions" menu. Opens the menu on `row` and chooses `item`.
 */
export async function chooseTaskAction(row: Locator, item: string) {
  await row.getByRole('button', { name: 'Task actions', exact: true }).click()
  await row.page().getByRole('menuitem', { name: item, exact: true }).click()
}

/**
 * Sets a task's priority from its actions menu ("Low", "Normal", "High").
 */
export async function choosePriority(row: Locator, level: string) {
  await row.getByRole('button', { name: 'Task actions', exact: true }).click()
  await row.page().getByRole('menuitemradio', { name: level, exact: true }).click()
}

/**
 * Change 06: the signed-in email, the theme switch and Sign out are in the
 * account menu, the round avatar button in the top bar.
 */
export async function openAccountMenu(page: import('playwright').Page) {
  await page.getByRole('banner').getByRole('button', { name: 'Account menu', exact: true }).click()
  return page.getByRole('menu')
}

export async function signOut(page: import('playwright').Page) {
  await openAccountMenu(page)
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click()
}

/**
 * The priority a task's badge shows ("Low", "Normal" or "High"), from its
 * accessible name "Priority: <level>".
 */
export async function priorityOf(row: Locator) {
  const label = await row.getByRole('button', { name: /^Priority: / }).getAttribute('aria-label')
  return label?.replace('Priority: ', '')
}
