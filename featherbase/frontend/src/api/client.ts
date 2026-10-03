import { clearToken, getToken } from "../auth/token";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** An error from the server, carrying the sentence a person should see. */
export class ApiClientError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
  }
}

// Loco renders errors as { error, description }; the description is the
// sentence the spec words.
async function messageOf(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { description?: string; error?: string };
    return data.description ?? data.error ?? `Request failed (${res.status})`;
  } catch {
    if (res.status === 413) return "This file is larger than 50 MB.";
    return `Request failed (${res.status})`;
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
  throw new ApiClientError(res.status, await messageOf(res));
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
