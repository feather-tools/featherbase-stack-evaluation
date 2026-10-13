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
const headers: Middleware = {
  onRequest({ request }) {
    request.headers.set("X-Time-Zone", Intl.DateTimeFormat().resolvedOptions().timeZone);
    request.headers.set("X-Locale", navigator.language);
    const token = cookie("csrftoken");
    if (token) request.headers.set("X-CSRFToken", token);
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
