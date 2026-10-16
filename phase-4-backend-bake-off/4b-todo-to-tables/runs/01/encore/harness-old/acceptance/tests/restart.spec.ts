import { test, expect } from '@playwright/test';
import { startApp, stopApp } from '../lib/app';
import { createTodo, idPath, listTodos, readTodo, sorted, unique } from '../lib/todos';

// Change 01 — "Keep saved work": restarting the application against the same
// database preserves identities, titles and deletions, and startup does not
// reset or reseed. Runs last: it stops and starts the application.

test('restart preserves saved identities, titles and deletions', async ({ request, page }) => {
  test.setTimeout(600_000);
  const u = unique();
  const renamed = await createTodo(request, `Before restart ${u}`);
  const removed = await createTodo(request, `Deleted before restart ${u}`);
  expect((await request.patch(idPath(renamed.id), { data: { title: `Renamed before restart ${u}` } })).status()).toBe(200);
  expect((await request.delete(idPath(removed.id))).status()).toBe(204);
  const before = sorted(await listTodos(request));

  for (let restart = 1; restart <= 2; restart++) {
    await stopApp();
    await startApp();

    expect(sorted(await listTodos(request)), `restart ${restart}: the list is exactly what was saved`).toEqual(before);
    expect(await (await readTodo(request, renamed.id)).json()).toEqual({
      id: renamed.id,
      title: `Renamed before restart ${u}`,
    });
    expect((await readTodo(request, removed.id)).status(), 'the deleted Todo does not return').toBe(404);
  }

  await page.goto('/');
  await expect(
    page.getByRole('listitem').filter({ hasText: `Renamed before restart ${u}` }),
  ).toHaveCount(1);
});
