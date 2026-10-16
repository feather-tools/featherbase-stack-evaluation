import SwaggerParser from "@apidevtools/swagger-parser";
import { validate as validateOpenApi31 } from "@hyperjump/json-schema/openapi-3-1";
import { APIRequestContext, expect, Page, request as playwrightRequest, test } from "@playwright/test";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { withE2eDatabase } from "./db";
import { baseUrl } from "./server";
import { OWNER } from "./users";

const items = (page: Page) => page.getByRole("list", { name: "Todos" }).getByRole("listitem");
const item = (page: Page, title: string) => items(page).filter({ hasText: title });
const titles = (page: Page) => items(page).locator('[data-part="title"]');

async function clearTodos(request: APIRequestContext) {
  const { todos } = await (await request.get("/todos")).json();
  for (const t of todos) await request.delete(`/todos/${t.id}`);
}

async function seed(request: APIRequestContext, titles: string[]) {
  const made = [];
  for (const title of titles) made.push(await (await request.post("/todos", { data: { title } })).json());
  return made;
}

// Makes the database hand back a todo without a title, as a bug might.
async function withTitlelessTodo<T>(fn: () => Promise<T>): Promise<T> {
  return withE2eDatabase(async (db) => {
    await db.query("ALTER TABLE todos ALTER COLUMN title DROP NOT NULL");
    await db.query("INSERT INTO todos (title) VALUES (NULL)");
    try {
      return await fn();
    } finally {
      await db.query("DELETE FROM todos WHERE title IS NULL");
      await db.query("ALTER TABLE todos ALTER COLUMN title SET NOT NULL");
    }
  });
}

test.beforeEach(async ({ request }) => clearTodos(request));

// Just enough of an OpenAPI operation for the test below.
interface Response {
  $ref?: string;
  content?: Record<string, { schema: object }>;
}
interface Operation {
  operationId: string;
  responses: Record<string, Response>;
}

test.describe("Set a priority", () => {
  test("Make it urgent", async ({ page, request }) => {
    await seed(request, ["Walk dog", "Buy milk", "Pay rent"]);
    const { todos } = await (await request.get("/todos")).json();
    await request.patch(`/todos/${todos[1].id}`, { data: { version: 1, done: true } });
    await page.goto("/");
    const priority = item(page, "Buy milk").getByRole("button", { name: /^Priority: / });
    await expect(priority).toHaveAccessibleName("Priority: Normal");
    // The badge cycles Low → Normal → High (change 06).
    await priority.click();

    const asLeft = async () => {
      await expect(titles(page)).toHaveText(["Pay rent", "Buy milk", "Walk dog"]);
      await expect(item(page, "Buy milk").getByRole("button", { name: /^Priority: / })).toHaveAccessibleName(
        "Priority: High",
      );
      await expect(item(page, "Buy milk").getByRole("checkbox", { name: "Done" })).toBeChecked();
    };
    await asLeft();
    await page.reload();
    await asLeft();
  });

  test("Add without choosing", async ({ page }) => {
    await page.goto("/");
    const newTitle = page.getByRole("textbox", { name: "New todo title" });
    await expect(page.getByRole("combobox", { name: "New todo priority" })).toHaveValue("normal");
    await newTitle.fill("Call Sam");
    await newTitle.press("Enter");
    await expect(item(page, "Call Sam").getByRole("button", { name: /^Priority: / })).toHaveAccessibleName("Priority: Normal");
    await page.reload();
    await expect(item(page, "Call Sam").getByRole("button", { name: /^Priority: / })).toHaveAccessibleName("Priority: Normal");
  });
});

test.describe("The contract is enforced both ways", () => {
  test("A bad priority", async ({ request }) => {
    const [milk] = await seed(request, ["Buy milk"]);
    const before = await (await request.get("/todos")).json();
    for (const res of [
      await request.post("/todos", { data: { title: "Call Sam", priority: "urgent" } }),
      await request.patch(`/todos/${milk.id}`, { data: { version: 1, title: "Buy bread", priority: "urgent" } }),
    ]) {
      expect(res.status()).toBe(400);
      const body = await res.json();
      expect(body.code).toBe("invalid_argument");
      expect(body.message).toMatch(/priority: invalid type: string "urgent", expected "low", "normal", or "high"/);
    }
    expect(await (await request.get("/todos")).json()).toEqual(before);
  });

  test("The server builds a bad response", async ({ request }) => {
    await seed(request, ["Buy milk"]);
    const res = await withTitlelessTodo(() => request.get("/todos"));
    expect(res.status()).toBe(500);
    expect(await res.json()).toEqual({
      code: "internal",
      message: "an internal error occurred",
      details: null,
      internal_message: "the response broke the API contract",
    });
  });
});

test.describe("A published API contract", () => {
  // A client that knows only the document: operations by operationId, the
  // cookie's name from the security scheme, and every response checked
  // against the schema the document gives for its status.
  test("Use the API from the document alone", async () => {
    const api = await playwrightRequest.newContext({ baseURL: baseUrl() });
    const doc = await (await api.get("/openapi.json")).json();
    await SwaggerParser.validate(structuredClone(doc));
    expect(doc.openapi).toBe("3.1.0");
    // swagger-parser is lenient about 3.1; the official 3.1 schema is not.
    const official = await validateOpenApi31("https://spec.openapis.org/oas/3.1/schema-base", doc, "BASIC");
    expect(official.valid ? [] : official.errors).toEqual([]);

    const ajv = new Ajv2020({ strict: false });
    addFormats.default(ajv);
    ajv.addSchema(doc, "doc");
    const ops = new Map<string, { path: string; method: string; op: Operation }>();
    for (const [path, item] of Object.entries<Record<string, Operation>>(doc.paths)) {
      for (const [method, op] of Object.entries(item)) ops.set(op.operationId, { path, method, op });
    }
    const cookieName = doc.components.securitySchemes.session.name;
    let cookie = "";

    const call = async (operationId: string, params: Record<string, unknown> = {}, body?: unknown) => {
      const { path, method, op } = ops.get(operationId)!;
      const url = path.replace(/\{(\w+)\}/g, (_: string, k: string) => String(params[k]));
      const res = await api.fetch(url, {
        method: method.toUpperCase(),
        headers: cookie ? { cookie } : {},
        data: body === undefined ? undefined : JSON.stringify(body),
      });
      const status = String(res.status());
      expect(Object.keys(op.responses), `${operationId} documents ${status}`).toContain(status);
      const text = await res.text();
      const json = text ? JSON.parse(text) : undefined;
      // The response's schema, following a shared-response $ref if there is one.
      const ref: string | undefined = op.responses[status].$ref;
      const response = ref ? doc.components.responses[ref.split("/").pop()!] : op.responses[status];
      const pointer = ref
        ? `${ref}/content/application~1json/schema`
        : `#/paths/${encodeURIComponent(path.replaceAll("/", "~1"))}/${method}/responses/${status}/content/application~1json/schema`;
      if (response.content) {
        const validate = ajv.compile({ $ref: `doc${pointer}` });
        expect(validate(json), `${operationId} ${status}: ${ajv.errorsText(validate.errors)}`).toBe(true);
      } else {
        expect(json).toBeUndefined();
      }
      return { status: res.status(), json, headers: res.headers() };
    };

    const signedIn = await call("POST:todo.signin", {}, OWNER);
    expect(signedIn.status).toBe(200);
    cookie = signedIn.headers["set-cookie"].split(";")[0];
    expect(cookie.startsWith(`${cookieName}=`)).toBe(true);

    const milk = (await call("POST:todo.create", {}, { title: "Buy milk", priority: "high" })).json;
    expect((await call("GET:todo.list")).json.todos).toEqual([milk]);
    const changed = await call("PATCH:todo.update", { id: milk.id }, { version: milk.version, title: "Buy bread", done: true });
    expect(changed.json).toEqual({ ...milk, title: "Buy bread", done: true, version: 2 });
    expect((await call("DELETE:todo.remove", { id: milk.id })).status).toBe(200);

    // A bad request, a missing todo and a server error, each as documented.
    const bad = await call("POST:todo.create", {}, { title: "Call Sam", priority: "urgent" });
    expect([bad.status, bad.json.code]).toEqual([400, "invalid_argument"]);
    const missing = await call("DELETE:todo.remove", { id: milk.id });
    expect([missing.status, missing.json.code]).toEqual([404, "not_found"]);
    const broken = await withTitlelessTodo(() => call("GET:todo.list"));
    expect([broken.status, broken.json.code]).toEqual([500, "internal"]);
    await api.dispose();
  });
});
