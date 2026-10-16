import { test, expect, type Page } from '@playwright/test';
import { byId, createTodo, listTodos, unique } from '../lib/todos';

// Change 01 in the browser. Controls are found only by accessible role and
// name (CONTRACT.md → Browser). Keyboard behaviour is change 04 and is not
// exercised: every action clicks its button.

// Items are matched by the text they contain, so the title need not sit in an
// element of its own. No title used here is a substring of another.
const item = (page: Page, title: string) => page.getByRole('listitem').filter({ hasText: title });

async function add(page: Page, title: string) {
  await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill(title);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(item(page, title)).toHaveCount(1);
}

async function rename(page: Page, from: string, to: string, confirm: 'Save' | 'Cancel' = 'Save') {
  await item(page, from).first().getByRole('button', { name: 'Rename', exact: true }).click();
  const input = page.getByRole('textbox', { name: 'Todo title', exact: true });
  await expect(input).toBeVisible();
  await input.fill(to);
  await page.getByRole('button', { name: confirm, exact: true }).click();
}

test('spec scenario in the browser: add two, rename one, delete the other', async ({ page, request }) => {
  const u = unique();
  await page.goto('/');
  await add(page, `Buy milk ${u}`);
  await page.getByRole('textbox', { name: 'New todo title', exact: true }).fill(`Buy milk ${u}`);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(item(page, `Buy milk ${u}`)).toHaveCount(2);

  const created = (await listTodos(request)).filter((t) => t.title === `Buy milk ${u}`);
  expect(created, 'both Todos were saved with separate identities').toHaveLength(2);

  await rename(page, `Buy milk ${u}`, `Buy bread ${u}`);
  await expect(item(page, `Buy bread ${u}`)).toHaveCount(1);
  await expect(item(page, `Buy milk ${u}`)).toHaveCount(1);

  await item(page, `Buy milk ${u}`).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(item(page, `Buy milk ${u}`)).toHaveCount(0);
  await expect(item(page, `Buy bread ${u}`)).toHaveCount(1);

  const after = await listTodos(request);
  const survivors = after.filter((t) => t.title.endsWith(u));
  expect(survivors, 'only the renamed Todo remains').toHaveLength(1);
  expect(survivors[0].title).toBe(`Buy bread ${u}`);
  expect(
    created.map((t) => String(t.id)),
    'the renamed Todo kept one of the original identities',
  ).toContain(String(survivors[0].id));
});

test('cancelling a rename saves nothing', async ({ page, request }) => {
  const title = `Stay the same ${unique()}`;
  const todo = await createTodo(request, title);
  await page.goto('/');
  await rename(page, title, `Changed ${unique()}`, 'Cancel');
  await expect(item(page, title)).toHaveCount(1);
  expect(byId(await listTodos(request), todo.id)?.title).toBe(title);
});

test('titles render as literal text, never markup', async ({ page, request }) => {
  const markup = `<img src=x onerror="window.__pwned=1"><b>bold</b><script>window.__pwned=2</script>`;
  const typed = `${markup} typed ${unique()}`;
  const posted = `${markup} posted ${unique()}`;
  await page.goto('/');
  await add(page, typed);
  await createTodo(request, posted);
  await page.reload();

  await expect(item(page, typed)).toHaveCount(1);
  await expect(item(page, posted)).toHaveCount(1);
  expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
  await expect(page.getByRole('list').locator('b, img, script')).toHaveCount(0);
});

test('saved work survives a reload and appears in another browser session', async ({ page, browser, request }) => {
  const u = unique();
  await page.goto('/');
  await add(page, `Kept ${u}`);
  await add(page, `Renamed ${u}`);
  await add(page, `Removed ${u}`);
  await rename(page, `Renamed ${u}`, `Renamed again ${u}`);
  await expect(item(page, `Renamed again ${u}`)).toHaveCount(1);
  await item(page, `Removed ${u}`).getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(item(page, `Removed ${u}`)).toHaveCount(0);

  await page.reload();
  for (const p of [page, await (await browser.newContext()).newPage()]) {
    if (p !== page) await p.goto('/');
    await expect(item(p, `Kept ${u}`)).toHaveCount(1);
    await expect(item(p, `Renamed again ${u}`)).toHaveCount(1);
    await expect(item(p, `Renamed ${u}`)).toHaveCount(0);
    await expect(item(p, `Removed ${u}`)).toHaveCount(0);
  }

  // What the browser shows is what the server saved.
  const titles = (await listTodos(request)).map((t) => t.title);
  expect(titles).toContain(`Renamed again ${u}`);
  expect(titles).not.toContain(`Removed ${u}`);
});
