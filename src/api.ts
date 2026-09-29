import Client, { APIError, ErrCode } from "./lib/client.ts";

// Encore serves this page, so the API is on the same origin. The Vite dev
// server talks to `encore run` at VITE_API_URL, set from API_PORT in
// vite.config.ts; that is another port on the same site, so the session
// cookie still goes along with `credentials: "include"`.
export const client = new Client(
  import.meta.env.DEV ? import.meta.env.VITE_API_URL : window.location.origin,
  { requestInit: { credentials: "include" } },
);

export const isSignedOut = (err: unknown) =>
  err instanceof APIError && err.code === ErrCode.Unauthenticated;

export const hasCode = (err: unknown, code: ErrCode) =>
  err instanceof APIError && err.code === code;

export { APIError, ErrCode };
