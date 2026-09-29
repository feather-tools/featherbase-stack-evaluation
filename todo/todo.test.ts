import { APIError, ErrCode } from "encore.dev/api";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { beforeEach, describe, expect, it } from "vitest";
import { create, list, remove, update } from "./todo";

const db = SQLDatabase.named("todo");

beforeEach(async () => {
  await db.exec`DELETE FROM todos`;
});

async function titles(): Promise<string[]> {
  return (await list()).todos.map((t) => t.title);
}

async function errorOf(p: Promise<unknown>): Promise<APIError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof APIError) return err;
    throw err;
  }
  throw new Error("expected the call to fail");
}

describe("Add a todo", () => {
  it("Add", async () => {
    await create({ title: "Walk dog" });
    await create({ title: "  Buy milk  " });
    expect(await titles()).toEqual(["Buy milk", "Walk dog"]);
  });

  it("Blank title", async () => {
    const addErr = await errorOf(create({ title: "   " }));
    expect(addErr.code).toBe(ErrCode.InvalidArgument);
    expect(await titles()).toEqual([]);

    const todo = await create({ title: "Buy milk" });
    const renameErr = await errorOf(update({ id: todo.id, title: "   " }));
    expect(renameErr.code).toBe(ErrCode.InvalidArgument);
    expect(await titles()).toEqual(["Buy milk"]);
  });

  it("Order stays put", async () => {
    const lower = await create({ title: "Walk dog" });
    await create({ title: "Buy milk" });
    await update({ id: lower.id, title: "Walk cat" });
    await update({ id: lower.id, done: true });
    expect(await titles()).toEqual(["Buy milk", "Walk cat"]);
  });
});

describe("Rename a todo", () => {
  it("Rename with the button", async () => {
    const todo = await create({ title: "Buy milk" });
    await update({ id: todo.id, title: "Buy bread" });
    expect(await titles()).toEqual(["Buy bread"]);
  });
});

describe("Delete a todo", () => {
  it("Delete", async () => {
    const todo = await create({ title: "Buy bread" });
    await remove({ id: todo.id });
    expect(await titles()).toEqual([]);
  });
});

describe("Mark a todo done", () => {
  it("Toggle done", async () => {
    const todo = await create({ title: "Buy milk" });
    expect((await update({ id: todo.id, done: true })).done).toBe(true);
    expect((await list()).todos[0].done).toBe(true);
    expect((await update({ id: todo.id, done: false })).done).toBe(false);
    expect((await list()).todos[0].done).toBe(false);
  });
});
