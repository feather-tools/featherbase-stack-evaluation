import path from "node:path";

// Test accounts for the browser tests. They exist only in the e2e namespace's
// database, which global setup empties at the start of every run.
export const OWNER = { email: "owner@example.com", password: "owner-password" };
export const SAM = { email: "sam@example.com", password: "sam-password" };

const STATE_DIR = path.resolve(import.meta.dirname, "..", "node_modules", ".cache", "e2e");
// The owner's signed-in browser state, shared by every test (playwright.config.ts).
export const OWNER_STATE = path.join(STATE_DIR, "owner.json");
export const SIGNED_OUT = { cookies: [], origins: [] };
