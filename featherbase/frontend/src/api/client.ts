import { clearToken, getToken } from "../auth/token";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** An error from the server, carrying the sentence a person should see. */
export class ApiClientError extends Error {
  readonly status: number;
  /** The `errors` the server sent with it, e.g. a row as it is now. */
  readonly details: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.details = details;
  }
}

// Loco renders errors as { error, description }; the description is the
// sentence the spec words.
async function errorOf(res: Response): Promise<ApiClientError> {
  try {
    const data = (await res.json()) as { description?: string; error?: string; errors?: unknown };
    return new ApiClientError(res.status, data.description ?? data.error ?? `Request failed (${res.status})`, data.errors);
  } catch {
    if (res.status === 413) return new ApiClientError(res.status, "This file is larger than 50 MB.");
    return new ApiClientError(res.status, `Request failed (${res.status})`);
  }
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function handle<T>(res: Response): Promise<T> {
  if (res.ok) {
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }
  if (res.status === 401 && !res.url.endsWith("/api/auth/login")) {
    clearToken();
    window.location.href = "/login";
  }
  throw await errorOf(res);
}

export async function request<T>(method: HttpMethod, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { ...authHeaders() };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(path, {
    method,
    headers,
    credentials: "same-origin",
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return handle<T>(res);
}

/** Uploads a file as multipart form data. */
export async function upload<T>(path: string, file: File): Promise<T> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(path, { method: "POST", headers: authHeaders(), body: form });
  return handle<T>(res);
}

export const get = <T,>(path: string) => request<T>("GET", path);
export const post = <T,>(path: string, body: unknown) => request<T>("POST", path, body);
export const put = <T,>(path: string, body: unknown) => request<T>("PUT", path, body);
export const del = (path: string) => request<void>("DELETE", path);
