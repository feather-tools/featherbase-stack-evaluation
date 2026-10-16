import createFetchClient, { type Middleware } from "openapi-fetch";
import createClient from "openapi-react-query";
import type { paths } from "./schema";

function cookie(name: string): string | undefined {
  return document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

// Every request says which browser settings to fall back on (design §4),
// and carries Django's CSRF token.
let csrfReady: Promise<unknown> | null = null;

/** Make sure Django's CSRF cookie exists before a write (a fresh session may
 * not have it yet). */
export async function ensureCsrfCookie(): Promise<string | undefined> {
  if (!cookie("csrftoken")) {
    csrfReady ??= fetch("/api/auth/csrf", { credentials: "same-origin" }).finally(() => (csrfReady = null));
    await csrfReady;
  }
  return cookie("csrftoken");
}

/** The browser settings the server falls back on (design §4): sent with every request. */
export function browserHeaders(): Record<string, string> {
  return { "X-Time-Zone": Intl.DateTimeFormat().resolvedOptions().timeZone, "X-Locale": navigator.language };
}

const headers: Middleware = {
  async onRequest({ request }) {
    for (const [name, value] of Object.entries(browserHeaders())) request.headers.set(name, value);
    if (request.method !== "GET" && request.method !== "HEAD") {
      const token = await ensureCsrfCookie();
      if (token) request.headers.set("X-CSRFToken", token);
    }
    return request;
  },
};

export const fetchClient = createFetchClient<paths>({ baseUrl: "", credentials: "same-origin" });
fetchClient.use(headers);
export const $api = createClient(fetchClient);

/** The one error shape every API error has. */
export type ApiError = { message: string };

export function messageOf(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) return String((error as ApiError).message);
  return "Something went wrong.";
}
