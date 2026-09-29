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
type Status = 400 | 401 | 404 | 409 | 500;

interface Operation {
  // Needs the session cookie.
  auth: boolean;
  // Error statuses this operation can answer, besides 500.
  errors: Exclude<Status, 500>[];
  // Sets or clears the session cookie.
  setsCookie?: boolean;
  // Extra JSON Schema keywords for request body properties (Encore's
  // validators aren't in its OpenAPI output).
  body?: Record<string, Json>;
  // A raw endpoint: Encore knows nothing of its response.
  rawResponse?: Json;
}

const NO_NUL = { pattern: "^[^\\u0000]*$" };
const TITLE = { ...NO_NUL, description: "Trimmed; must not be blank or contain NUL characters." };

// Every operation Encore reports must be described here.
const OPERATIONS: Record<string, Operation> = {
  "POST:todo.signup": {
    auth: false,
    errors: [400, 409],
    setsCookie: true,
    body: { email: { format: "email" }, password: { minLength: 8 } },
  },
  "POST:todo.signin": { auth: false, errors: [400, 401], setsCookie: true },
  "POST:todo.signout": { auth: false, errors: [], setsCookie: true },
  "GET:todo.me": { auth: true, errors: [401] },
  "GET:todo.list": { auth: true, errors: [401] },
  "POST:todo.create": { auth: true, errors: [400, 401], body: { title: TITLE } },
  "PATCH:todo.update": { auth: true, errors: [400, 401, 404], body: { title: TITLE } },
  "DELETE:todo.remove": { auth: true, errors: [400, 401, 404] },
  "GET:todo.openapi": {
    auth: false,
    errors: [],
    rawResponse: { type: "object", description: "This document." },
  },
};

const ERRORS: Record<Status, { name: string; code: string; description: string }> = {
  400: { name: "BadRequest", code: "invalid_argument", description: "The request doesn't match the contract (malformed JSON, a wrong type, a value that isn't allowed, a blank title, a non-numeric id). Nothing was saved." },
  401: { name: "Unauthenticated", code: "unauthenticated", description: "No valid session, or a wrong email or password." },
  404: { name: "NotFound", code: "not_found", description: "No todo has this id." },
  409: { name: "Conflict", code: "already_exists", description: "That email is already taken." },
  500: { name: "InternalError", code: "internal", description: "Something went wrong on the server, or it built a response that breaks this contract. No internal details are included." },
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
      for (const status of [...spec.errors, 500] as Status[]) {
        responses[String(status)] = { $ref: `#/components/responses/${ERRORS[status].name}` };
      }
      ((paths[p] ??= {}) as Json)[method] = out;
    }
  }
  const missing = Object.keys(OPERATIONS).filter((id) => !seen.has(id));
  if (missing.length) throw new Error(`OPERATIONS describes operations Encore no longer reports: ${missing.join(", ")}`);

  const components = encore.components as Json;
  const errorResponses = Object.fromEntries(
    Object.values(ERRORS).map((e) => [
      e.name,
      {
        description: e.description,
        content: {
          "application/json": {
            schema: { allOf: [{ $ref: "#/components/schemas/Error" }, { properties: { code: { const: e.code } } }] },
          },
        },
      },
    ]),
  );

  return sortKeys({
    openapi: "3.1.0",
    info: {
      title: "Todos API",
      version: "3",
      description:
        "A shared todo list. Sign up or sign in to get the `session` cookie, then send it with every other request. " +
        "Every request is checked against this document before it is handled; a response that would break it becomes a 500.",
    },
    servers: [{ url: "/", description: "The app's own origin" }],
    paths,
    components: {
      schemas: {
        ...(strict(fixSchema(components.schemas)) as Json),
        Error: {
          type: "object",
          required: ["code", "message", "details"],
          properties: {
            code: { type: "string", description: "Encore error code, e.g. `invalid_argument`, `not_found`, `internal`." },
            message: { type: "string" },
            details: { description: "Always null here." },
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
