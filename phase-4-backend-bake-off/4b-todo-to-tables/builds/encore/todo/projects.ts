import { api, APIError, Header } from "encore.dev/api";
import { MatchesRegexp } from "encore.dev/validate";
import { getAuthData } from "~encore/auth";
import { db } from "./db";
import { cleanTitle } from "./titles";

export interface Project {
  id: number;
  title: string;
}

interface ListResponse {
  projects: Project[];
}

interface CreateRequest {
  title: string & MatchesRegexp<"^[^\x00]*$">;
  // Sending the same key again returns the project it made.
  key?: Header<"Idempotency-Key">;
}

interface RenameRequest {
  id: number;
  title: string & MatchesRegexp<"^[^\x00]*$">;
}

interface DeleteRequest {
  id: number;
}

function checkId(id: number): number {
  if (!Number.isSafeInteger(id) || id < 1) throw APIError.notFound("project not found");
  return id;
}

// For todos: refuses a project that doesn't exist (or no longer does).
export async function requireProject(id: number) {
  const ok = Number.isSafeInteger(id) && id > 0 && (await db.queryRow`SELECT 1 FROM projects WHERE id = ${id}`);
  if (!ok) throw APIError.failedPrecondition("That project doesn't exist any more.");
}

// Lists all projects, oldest first.
export const listProjects = api(
  { expose: true, method: "GET", path: "/projects", auth: true },
  async (): Promise<ListResponse> => {
    const projects = await db.queryAll<Project>`SELECT id, title FROM projects ORDER BY id`;
    return { projects };
  },
);

// Creates a project.
export const createProject = api(
  { expose: true, method: "POST", path: "/projects", auth: true },
  async ({ title, key }: CreateRequest): Promise<Project> => {
    const clean = cleanTitle(title);
    const made = await db.queryRow<Project>`
      INSERT INTO projects (title, created_by, create_key)
      VALUES (${clean}, ${Number(getAuthData()!.userID)}, ${key ?? null})
      ON CONFLICT (create_key) DO NOTHING
      RETURNING id, title`;
    const project = made ?? (await db.queryRow<Project>`SELECT id, title FROM projects WHERE create_key = ${key!}`);
    if (!project) throw APIError.notFound("project not found");
    return project;
  },
);

// Renames a project.
export const renameProject = api(
  { expose: true, method: "PATCH", path: "/projects/:id", auth: true },
  async ({ id, title }: RenameRequest): Promise<Project> => {
    const project = await db.queryRow<Project>`
      UPDATE projects SET title = ${cleanTitle(title)} WHERE id = ${checkId(id)} RETURNING id, title`;
    if (!project) throw APIError.notFound("project not found");
    return project;
  },
);

// Deletes a project, only if no todo is in it.
export const deleteProject = api(
  { expose: true, method: "DELETE", path: "/projects/:id", auth: true },
  async ({ id }: DeleteRequest): Promise<void> => {
    const deleted = await db.queryRow`
      DELETE FROM projects
      WHERE id = ${checkId(id)} AND NOT EXISTS (SELECT 1 FROM todos WHERE project_id = ${id})
      RETURNING id`;
    if (deleted) return;
    if (!(await db.queryRow`SELECT 1 FROM projects WHERE id = ${id}`)) throw APIError.notFound("project not found");
    throw APIError.failedPrecondition("This project still has todos. Move or delete them first.");
  },
);
