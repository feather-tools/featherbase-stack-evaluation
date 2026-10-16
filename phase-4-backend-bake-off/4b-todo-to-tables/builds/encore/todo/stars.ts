import { api, APIError } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { db } from "./db";

interface StarsResponse {
  // My starred projects, in the order I starred them.
  projectIds: number[];
}

interface StarRequest {
  projectId: number;
}

const me = () => Number(getAuthData()!.userID);

async function myStars(): Promise<StarsResponse> {
  const rows = await db.queryAll<{ project_id: number }>`
    SELECT project_id FROM stars WHERE user_id = ${me()} ORDER BY starred_at, project_id`;
  return { projectIds: rows.map((r) => r.project_id) };
}

function checkProjectId(id: number): number {
  if (!Number.isSafeInteger(id) || id < 1) throw APIError.notFound("project not found");
  return id;
}

// My starred projects, oldest star first. Stars are mine alone.
export const listStars = api(
  { expose: true, method: "GET", path: "/stars", auth: true },
  async (): Promise<StarsResponse> => myStars(),
);

// Stars a project for me. Starring it again changes nothing.
export const star = api(
  { expose: true, method: "PUT", path: "/stars/:projectId", auth: true },
  async ({ projectId }: StarRequest): Promise<StarsResponse> => {
    const inserted = await db.queryRow`
      INSERT INTO stars (user_id, project_id)
      SELECT ${me()}, id FROM projects WHERE id = ${checkProjectId(projectId)}
      ON CONFLICT (user_id, project_id) DO NOTHING
      RETURNING project_id`;
    if (!inserted && !(await db.queryRow`SELECT 1 FROM projects WHERE id = ${projectId}`)) {
      throw APIError.notFound("project not found");
    }
    return myStars();
  },
);

// Unstars a project for me; the project itself doesn't change. Unstarring
// one that isn't starred (or no longer exists) changes nothing.
export const unstar = api(
  { expose: true, method: "DELETE", path: "/stars/:projectId", auth: true },
  async ({ projectId }: StarRequest): Promise<StarsResponse> => {
    await db.exec`DELETE FROM stars WHERE user_id = ${me()} AND project_id = ${checkProjectId(projectId)}`;
    return myStars();
  },
);
