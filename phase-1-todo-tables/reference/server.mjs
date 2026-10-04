// Throwaway reference used only to validate the acceptance suite.
// FAULT=<name> switches in exactly one deliberate defect.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';

const FAULT = process.env.FAULT ?? '';
const PORT = Number(process.env.PORT ?? 8199);
const sql = postgres(process.env.DATABASE_URL, { max: 5, onnotice: () => {} });

let memory = [];
let nextId = 1;
const store = FAULT === 'in_memory'
  ? {
      list: async () => memory,
      get: async (id) => memory.find((t) => t.id === id),
      create: async (title) => { const t = { id: nextId++, title }; memory.push(t); return t; },
      rename: async (id, title) => { const t = memory.find((x) => x.id === id); if (t) t.title = title; return t; },
      remove: async (id) => { const n = memory.length; memory = memory.filter((t) => t.id !== id); return memory.length < n; },
    }
  : {
      list: async () => sql`SELECT id::int, title FROM todo ORDER BY id`,
      get: async (id) => (await sql`SELECT id::int, title FROM todo WHERE id = ${id}`)[0],
      create: async (title) => (await sql`INSERT INTO todo (title) VALUES (${title}) RETURNING id::int, title`)[0],
      rename: async (id, title) => {
        if (FAULT === 'rename_changes_id') {
          const [old] = await sql`DELETE FROM todo WHERE id = ${id} RETURNING id`;
          if (!old) return undefined;
          return (await sql`INSERT INTO todo (title) VALUES (${title}) RETURNING id::int, title`)[0];
        }
        return (await sql`UPDATE todo SET title = ${title} WHERE id = ${id} RETURNING id::int, title`)[0];
      },
      remove: async (id) => {
        if (FAULT === 'delete_wrong_row') {
          const [t] = await sql`SELECT id FROM todo WHERE id = ${id}`;
          if (!t) return false;
          await sql`DELETE FROM todo WHERE id = (SELECT min(id) FROM todo)`;
          return true;
        }
        return (await sql`DELETE FROM todo WHERE id = ${id} RETURNING id`).length > 0;
      },
    };

if (FAULT === 'startup_wipe') await sql`DELETE FROM todo`;
if (FAULT === 'startup_seed') await sql`INSERT INTO todo (title) VALUES ('Welcome!')`;

let html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
if (FAULT === 'html_render') html = html.replace('span.textContent = t.title', 'span.innerHTML = t.title');
if (FAULT === 'missing_labels') html = html.replace('aria-label="New todo title"', '');
if (FAULT === 'client_only') html = html.replace('const CLIENT_ONLY = false', 'const CLIENT_ONLY = true');

const send = (res, status, body) => {
  if (body === undefined) { res.writeHead(status); return res.end(); }
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return JSON.parse(raw);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const m = url.pathname.match(/^\/api\/todos\/([^/]+)$/);
  const id = m ? Number(m[1]) : undefined;
  const missing = FAULT === 'no_404' ? 200 : 404;
  try {
    if (url.pathname === '/api/health') return send(res, 200, { ok: true });
    if (url.pathname === '/api/todos' && req.method === 'GET') return send(res, 200, await store.list());
    if (url.pathname === '/api/todos' && req.method === 'POST') {
      const { title } = await readJson(req);
      return send(res, FAULT === 'wrong_status' ? 200 : 201, await store.create(String(title)));
    }
    if (m && req.method === 'GET') {
      const t = await store.get(id);
      return t ? send(res, 200, t) : send(res, missing, { error: 'not found' });
    }
    if (m && req.method === 'PATCH') {
      const { title } = await readJson(req);
      const t = await store.rename(id, String(title));
      return t ? send(res, 200, t) : send(res, missing, { error: 'not found' });
    }
    if (m && req.method === 'DELETE') {
      return (await store.remove(id)) ? send(res, 204) : send(res, missing, { error: 'not found' });
    }
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    return send(res, 404, { error: 'no route' });
  } catch (e) {
    if (e instanceof SyntaxError && FAULT !== 'malformed_500') return send(res, 400, { error: 'malformed JSON' });
    return send(res, 500, { error: 'server error' });
  }
});

server.listen(PORT);
process.on('SIGTERM', () => server.close(() => sql.end().then(() => process.exit(0))));
