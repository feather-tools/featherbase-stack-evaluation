import { api, APIError } from "encore.dev/api";
import { db } from "./db";

// The schema version this build expects: the newest file in ./migrations.
// A server test fails if they differ.
export const SCHEMA_VERSION = 5;

const PROBE_TIMEOUT_MS = 2_000;
const TRUST_MS = 1_000;

// With the database gone, Encore's pool waits 30 seconds for a connection.
// A quick `SELECT 1` raced against a short timer tells us sooner. Concurrent
// callers share one probe, and a result is trusted for a second.
let last: { at: number; up: boolean } | undefined;
let inFlight: Promise<boolean> | undefined;

export function probeDatabase({ fresh = false } = {}): Promise<boolean> {
  if (!fresh && last && Date.now() - last.at < TRUST_MS) return Promise.resolve(last.up);
  inFlight ??= Promise.race([
    db.queryRow`SELECT 1 AS up`.then(() => true, () => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), PROBE_TIMEOUT_MS)),
  ]).then((up) => {
    last = { at: Date.now(), up };
    inFlight = undefined;
    return up;
  });
  return inFlight;
}

export const unavailable = () =>
  APIError.unavailable("The database is unavailable, so nothing was saved. Try again shortly.");

// Answers 503 at once if the database is known to be down.
export async function requireDatabase() {
  if (!(await probeDatabase())) throw unavailable();
}

interface Readiness {
  ready: boolean;
  schemaVersion: number;
}

// Ready only when the database answers and is migrated to SCHEMA_VERSION.
export const ready = api(
  { expose: true, method: "GET", path: "/ready" },
  async (): Promise<Readiness> => {
    if (!(await probeDatabase({ fresh: true }))) {
      throw APIError.unavailable("not ready: the database is unavailable");
    }
    const row = await db.queryRow<{ version: string | null }>`
      SELECT max(version)::text AS version FROM schema_migrations WHERE NOT dirty`;
    const schemaVersion = Number(row?.version ?? 0);
    if (schemaVersion !== SCHEMA_VERSION) {
      throw APIError.unavailable(
        `not ready: the database is at schema version ${schemaVersion}, this build needs ${SCHEMA_VERSION}`,
      );
    }
    return { ready: true, schemaVersion };
  },
);
