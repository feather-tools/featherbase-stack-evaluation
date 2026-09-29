// Builds the published API contract, todo/contract/openapi.json (OpenAPI 3.1).
//
// Encore generates the paths and the request and response schemas from the
// endpoints' TypeScript types (`encore gen client --lang=openapi`). Its output
// is OpenAPI 3.0, gets `string | null` wrong, and says nothing about sign-in,
// cookies, specific errors or validation rules. This script keeps Encore's
// paths and schemas and adds what Encore can't know, from OPERATIONS below.
//
//   npm run contract          regenerate the committed document
//   npm run contract:check    fail if the committed document is out of date
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const CONTRACT_PATH = path.resolve(import.meta.dirname, "..", "todo", "contract", "openapi.json");

type Json = Record<string, unknown>;

// Encore's error codes this API uses, with their HTTP statuses.
const CODES = {
  invalid_argument: { status: 400, name: "InvalidArgument", description: "The request doesn't match the contract (malformed JSON, a wrong type, a value that isn't allowed, a title that breaks the title rules, a non-numeric id). Nothing was saved. For titles, `details.rule` says which rule: `blank`, `too-long` or `line-break`." },
  failed_precondition: { status: 400, name: "FailedPrecondition", description: "The request is well-formed but the data doesn't allow it: the project still has todos, or the named project doesn't exist. Nothing was changed." },
  unauthenticated: { status: 401, name: "Unauthenticated", description: "No valid session, or a wrong email or password." },
  not_found: { status: 404, name: "NotFound", description: "Nothing has this id (it may have been deleted), or the id can't name anything. From adding a todo: the `Idempotency-Key` belongs to a todo that was added and then deleted, so it isn't added again." },
  already_exists: { status: 409, name: "AlreadyExists", description: "That email is already taken." },
  aborted: { status: 409, name: "Aborted", description: "Someone else changed the todo after the `version` you sent. Nothing was saved; `details.current` is the todo as it is now. Send its `version` to save anyway." },
  internal: { status: 500, name: "Internal", description: "Something went wrong on the server, or it built a response that breaks this contract. No internal details are included." },
  unavailable: { status: 503, name: "Unavailable", description: "The database is unavailable, so nothing was saved; try again shortly. From `GET /ready`: the app is not ready." },
} as const;
type Code = keyof typeof CODES;

interface Operation {
  // Needs the session cookie.
  auth: boolean;
  // Error codes this operation can answer, besides internal and unavailable.
  errors: Code[];
  // Sets or clears the session cookie.
  setsCookie?: boolean;
  // Extra JSON Schema keywords for request body properties (Encore's
  // validators aren't in its OpenAPI output).
  body?: Record<string, Json>;
  // A raw endpoint: Encore knows nothing of its response.
  rawResponse?: Json;
}

const NO_NUL = { pattern: "^[^\\u0000]*$" };
const TITLE = {
  ...NO_NUL,
  description: "Trimmed, then 1 to 200 characters (Unicode code points) with no line breaks and no NUL characters.",
};
const KEY_HEADER = "Sending the same `Idempotency-Key` again returns the result of the first request instead of repeating it.";

// Every operation Encore reports must be described here.
const OPERATIONS: Record<string, Operation> = {
  "POST:todo.signup": {
    auth: false,
    errors: ["invalid_argument", "already_exists"],
    setsCookie: true,
    body: { email: { format: "email" }, password: { minLength: 8 } },
  },
  "POST:todo.signin": { auth: false, errors: ["invalid_argument", "unauthenticated"], setsCookie: true },
  "POST:todo.signout": { auth: false, errors: [], setsCookie: true },
  "GET:todo.me": { auth: true, errors: ["unauthenticated"] },
  "GET:todo.list": { auth: true, errors: ["unauthenticated"] },
  "POST:todo.create": {
    auth: true,
    errors: ["invalid_argument", "failed_precondition", "unauthenticated", "not_found"],
    body: { title: TITLE },
  },
  "PATCH:todo.update": {
    auth: true,
    errors: ["invalid_argument", "failed_precondition", "unauthenticated", "not_found", "aborted"],
    body: {
      title: TITLE,
      version: {
        type: "integer",
        minimum: 1,
        maximum: 2147483647,
        description: "The todo's `version` you last saw. If it has changed since, the change is refused with `aborted`.",
      },
    },
  },
  "DELETE:todo.remove": { auth: true, errors: ["invalid_argument", "unauthenticated", "not_found"] },
  "GET:todo.titleProblems": { auth: true, errors: ["unauthenticated"] },
  "GET:todo.listProjects": { auth: true, errors: ["unauthenticated"] },
  "POST:todo.createProject": { auth: true, errors: ["invalid_argument", "unauthenticated"], body: { title: TITLE } },
  "PATCH:todo.renameProject": {
    auth: true,
    errors: ["invalid_argument", "unauthenticated", "not_found"],
    body: { title: TITLE },
  },
  "DELETE:todo.deleteProject": {
    auth: true,
    errors: ["invalid_argument", "failed_precondition", "unauthenticated", "not_found"],
  },
  "GET:todo.listStars": { auth: true, errors: ["unauthenticated"] },
  "PUT:todo.star": { auth: true, errors: ["invalid_argument", "unauthenticated", "not_found"] },
  "DELETE:todo.unstar": { auth: true, errors: ["invalid_argument", "unauthenticated", "not_found"] },
  "GET:todo.ready": { auth: false, errors: [] },
  "GET:todo.openapi": {
    auth: false,
    errors: [],
    rawResponse: { type: "object", description: "This document." },
  },
};

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

// OpenAPI 3.0 → 3.1 for what Encore emits: `nullable`, and its encoding of
// `T | null` as anyOf [T, {nullable boolean}]. Also moves Encore's comment
// titles into descriptions.
function fixSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(fixSchema);
  if (!isObj(s)) return s;
  let out: Json = { ...s };
  if (Array.isArray(out.anyOf) && out.nullable) {
    const real = (out.anyOf as Json[]).filter((b) => !(b.nullable && b.type === "boolean"));
    if (real.length === 1) {
      const { anyOf: _a, nullable: _n, ...rest } = out;
      out = real[0].$ref ? { ...rest, anyOf: [real[0], { type: "null" }] } : { ...rest, ...real[0], nullable: true };
    }
  }
  if (out.nullable === true) {
    const { nullable: _n, ...rest } = out;
    out = rest;
    if (typeof out.type === "string") out.type = [out.type, "null"];
  }
  if (typeof out.title === "string" && out.title.endsWith("\n")) {
    out.description = out.title.trim();
    delete out.title;
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, fixSchema(v)]));
}

// Responses are strict: a field the contract doesn't list is a contract break.
function strict(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(strict);
  if (!isObj(s)) return s;
  const out: Json = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, strict(v)]));
  if (out.type === "object" && isObj(out.properties)) out.additionalProperties = false;
  return out;
}

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (!isObj(v)) return v;
  return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
}

export function buildContract(encore: Json): Json {
  const paths: Json = {};
  const seen = new Set<string>();
  for (const [p, item] of Object.entries(encore.paths as Json)) {
    for (const [method, raw] of Object.entries(item as Json)) {
      const op = raw as Json;
      const id = op.operationId as string;
      if (id.includes(":web.")) continue; // the static UI, not the API
      const spec = OPERATIONS[id];
      if (!spec) throw new Error(`${id} is not described in scripts/contract.ts OPERATIONS`);
      seen.add(id);

      const out = fixSchema(op) as Json;
      if (typeof out.summary === "string") out.summary = out.summary.trim();
      out.security = spec.auth ? [{ session: [] }] : [];

      const body = (out.requestBody as Json | undefined)?.content as Json | undefined;
      const bodySchema = (body?.["application/json"] as Json | undefined)?.schema as Json | undefined;
      if (spec.body && bodySchema) {
        for (const [field, extra] of Object.entries(spec.body)) {
          Object.assign((bodySchema.properties as Json)[field] as Json, extra);
        }
      }
      if (bodySchema) {
        bodySchema.description = "Fields not listed here are ignored.";
      }

      const responses = out.responses as Json;
      delete responses.default;
      const ok = responses["200"] as Json;
      if (spec.rawResponse) {
        ok.content = { "application/json": { schema: spec.rawResponse } };
      }
      const okContent = ok.content as Json | undefined;
      if (okContent) okContent["application/json"] = strict(okContent["application/json"]);
      if (spec.setsCookie) {
        ok.headers = {
          "Set-Cookie": {
            description: "The `session` cookie (HttpOnly, SameSite=Lax). Sign-out clears it (Max-Age=0).",
            schema: { type: "string" },
          },
        };
      }
      for (const param of (out.parameters as Json[] | undefined) ?? []) {
        // Encore marks every parameter allowEmptyValue; OpenAPI 3.1 allows it
        // only on query parameters, and none of ours may be empty.
        delete param.allowEmptyValue;
        if (param.in === "header" && String(param.name).toLowerCase() === "idempotency-key") param.description = KEY_HEADER;
      }
      const byStatus = new Map<number, Code[]>();
      for (const code of [...spec.errors, "internal", "unavailable"] as Code[]) {
        const status = CODES[code].status;
        byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
      }
      for (const [status, codes] of byStatus) {
        responses[String(status)] =
          codes.length === 1
            ? { $ref: `#/components/responses/${CODES[codes[0]].name}` }
            : {
                description: codes.map((c) => `\`${c}\`: ${CODES[c].description}`).join("\n\n"),
                content: {
                  "application/json": {
                    schema: { oneOf: codes.map((c) => ({ $ref: `#/components/schemas/${CODES[c].name}Error` })) },
                  },
                },
              };
      }
      ((paths[p] ??= {}) as Json)[method] = out;
    }
  }
  const missing = Object.keys(OPERATIONS).filter((id) => !seen.has(id));
  if (missing.length) throw new Error(`OPERATIONS describes operations Encore no longer reports: ${missing.join(", ")}`);

  const components = encore.components as Json;
  const errorResponses = Object.fromEntries(
    Object.values(CODES).map((e) => [
      e.name,
      {
        description: e.description,
        content: { "application/json": { schema: { $ref: `#/components/schemas/${e.name}Error` } } },
      },
    ]),
  );
  const errorSchemas = Object.fromEntries(
    (Object.keys(CODES) as Code[]).map((code) => [
      `${CODES[code].name}Error`,
      {
        allOf: [
          { $ref: "#/components/schemas/Error" },
          {
            properties: {
              code: { const: code },
              ...(code === "aborted"
                ? {
                    details: {
                      type: "object",
                      required: ["current"],
                      properties: { current: { $ref: "#/components/schemas/todo.Todo" } },
                    },
                  }
                : {}),
            },
          },
        ],
      },
    ]),
  );

  return sortKeys({
    openapi: "3.1.0",
    info: {
      title: "Todos API",
      version: "6",
      description:
        "A shared todo list. Sign up or sign in to get the `session` cookie, then send it with every other request. " +
        "Every request is checked against this document before it is handled; a response that would break it becomes a 500.",
    },
    servers: [{ url: "/", description: "The app's own origin" }],
    paths,
    components: {
      schemas: {
        ...(strict(fixSchema(components.schemas)) as Json),
        ...errorSchemas,
        Error: {
          type: "object",
          required: ["code", "message", "details"],
          properties: {
            code: { type: "string", enum: Object.keys(CODES), description: "Encore's error code." },
            message: { type: "string" },
            details: { description: "null, or more about the error (see each code)." },
            internal_message: { type: ["string", "null"], description: "Development servers only." },
          },
        },
      },
      responses: errorResponses,
      securitySchemes: {
        session: {
          type: "apiKey",
          in: "cookie",
          name: "session",
          description: "Set by `POST /auth/signup` and `POST /auth/signin`.",
        },
      },
    },
  }) as Json;
}

export function generate(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "todo-contract-"));
  const raw = path.join(dir, "encore-openapi.json");
  try {
    execFileSync("encore", ["gen", "client", "--lang=openapi", `--output=${raw}`, "--env=local"], { stdio: "inherit" });
    const encore = JSON.parse(fs.readFileSync(raw, "utf8")) as Json;
    return JSON.stringify(buildContract(encore), null, 2) + "\n";
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === import.meta.filename) {
  const doc = generate();
  if (process.argv.includes("--check")) {
    if (fs.readFileSync(CONTRACT_PATH, "utf8") !== doc) {
      console.error("todo/contract/openapi.json is out of date; run `npm run contract` and commit it.");
      process.exit(1);
    }
    console.log("contract is up to date");
  } else {
    fs.writeFileSync(CONTRACT_PATH, doc);
    console.log(`wrote ${path.relative(process.cwd(), CONTRACT_PATH)}`);
  }
}
