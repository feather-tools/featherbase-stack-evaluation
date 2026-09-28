import { test, expect } from '@playwright/test';
import { byId, createTodo, idPath, listTodos, readTodo, sorted, unique } from '../lib/todos';

// Change 01 — "Manage a shared Todo list", over the HTTP contract.

test('health answers 200', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.status()).toBe(200);
});

test('create, list and read a Todo', async ({ request }) => {
  const title = `Write report ${unique()}`;
  const created = await createTodo(request, title);

  expect(byId(await listTodos(request), created.id)).toEqual({ id: created.id, title });

  const res = await readTodo(request, created.id);
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ id: created.id, title });
});

test('spec scenario: duplicates, rename keeps identity, delete removes only its target', async ({ request }) => {
  const u = unique();
  const unrelated = await createTodo(request, `Unrelated ${u}`);
  const first = await createTodo(request, `Buy milk ${u}`);
  const second = await createTodo(request, `Buy milk ${u}`);
  expect(String(first.id), 'duplicate titles get separate identities').not.toBe(String(second.id));

  const renamed = await request.patch(idPath(first.id), { data: { title: `Buy bread ${u}` } });
  expect(renamed.status()).toBe(200);
  expect(await renamed.json()).toEqual({ id: first.id, title: `Buy bread ${u}` });

  const deleted = await request.delete(idPath(second.id));
  expect(deleted.status()).toBe(204);

  const todos = await listTodos(request);
  expect(byId(todos, first.id)).toEqual({ id: first.id, title: `Buy bread ${u}` });
  expect(byId(todos, second.id)).toBeUndefined();
  expect(byId(todos, unrelated.id)).toEqual(unrelated);
  expect(todos.filter((t) => t.title.endsWith(u)).map((t) => t.title).sort()).toEqual([
    `Buy bread ${u}`,
    `Unrelated ${u}`,
  ]);
});

test('delete removes exactly one record', async ({ request }) => {
  const u = unique();
  const a = await createTodo(request, `A ${u}`);
  await createTodo(request, `B ${u}`);
  const before = (await listTodos(request)).length;
  expect((await request.delete(idPath(a.id))).status()).toBe(204);
  expect((await listTodos(request)).length).toBe(before - 1);
});

test('a missing record answers 404 on read, rename and delete', async ({ request }) => {
  const gone = await createTodo(request, `Short-lived ${unique()}`);
  expect((await request.delete(idPath(gone.id))).status()).toBe(204);

  expect((await readTodo(request, gone.id)).status()).toBe(404);
  expect((await request.patch(idPath(gone.id), { data: { title: 'x' } })).status()).toBe(404);
  expect((await request.delete(idPath(gone.id))).status()).toBe(404);
  expect(byId(await listTodos(request), gone.id), 'rename of a missing record does not recreate it').toBeUndefined();
});

test('titles are stored verbatim — markup and SQL are data', async ({ request }) => {
  const titles = [
    `<script>window.__pwned = 1</script> ${unique()}`,
    `<b>bold</b> & <i>italic</i> ${unique()}`,
    `Robert'); DROP TABLE todos;-- ${unique()}`,
    `O'Brien's "quoted" \\ backslash ${unique()}`,
    `Ünïcödé 日本語 🎉 ${unique()}`,
  ];
  for (const title of titles) {
    const created = await createTodo(request, title);
    expect(await (await readTodo(request, created.id)).json()).toEqual({ id: created.id, title });
  }
  const todos = await listTodos(request);
  for (const title of titles) expect(todos.map((t) => t.title)).toContain(title);
});

test('malformed JSON is a client error, writes nothing, and the server stays usable', async ({ request }) => {
  const target = await createTodo(request, `Keep me ${unique()}`);
  const before = await listTodos(request);

  const badCreate = await request.post('/api/todos', {
    headers: { 'content-type': 'application/json' },
    // A Buffer is sent as-is; a string would be JSON-encoded by Playwright.
    data: Buffer.from('{"title": "unterminated'),
  });
  expect(badCreate.status(), 'malformed JSON on create → 4xx').toBeGreaterThanOrEqual(400);
  expect(badCreate.status()).toBeLessThan(500);

  const badRename = await request.patch(idPath(target.id), {
    headers: { 'content-type': 'application/json' },
    data: Buffer.from('{"title": '),
  });
  expect(badRename.status(), 'malformed JSON on rename → 4xx').toBeGreaterThanOrEqual(400);
  expect(badRename.status()).toBeLessThan(500);

  expect(sorted(await listTodos(request))).toEqual(sorted(before));
  await createTodo(request, `Still works ${unique()}`);
});

test('responses are JSON', async ({ request }) => {
  const res = await request.get('/api/todos');
  expect(res.headers()['content-type']).toMatch(/application\/json/);
});
