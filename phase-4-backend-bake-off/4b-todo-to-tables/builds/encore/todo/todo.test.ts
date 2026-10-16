import { ErrCode } from "encore.dev/api";
import { beforeEach, describe, expect, it } from "vitest";
import { errorOf, resetData, signUp } from "./testing";

let me: Awaited<ReturnType<typeof signUp>>;

beforeEach(async () => {
  await resetData();
  me = await signUp();
});

async function titles(): Promise<string[]> {
  return (await me.list()).todos.map((t) => t.title);
}

describe("Add a todo", () => {
  it("Add", async () => {
    await me.create({ title: "Walk dog" });
    await me.create({ title: "  Buy milk  " });
    expect(await titles()).toEqual(["Buy milk", "Walk dog"]);
  });

  it("Blank title", async () => {
    const addErr = await errorOf(me.create({ title: "   " }));
    expect(addErr.code).toBe(ErrCode.InvalidArgument);
    expect(await titles()).toEqual([]);

    const todo = await me.create({ title: "Buy milk" });
    const renameErr = await errorOf(me.update({ id: todo.id, title: "   " }));
    expect(renameErr.code).toBe(ErrCode.InvalidArgument);
    expect(await titles()).toEqual(["Buy milk"]);
  });

  it("Order stays put", async () => {
    const lower = await me.create({ title: "Walk dog" });
    await me.create({ title: "Buy milk" });
    await me.update({ id: lower.id, title: "Walk cat" });
    await me.update({ id: lower.id, done: true });
    expect(await titles()).toEqual(["Buy milk", "Walk cat"]);
  });
});

describe("Rename a todo", () => {
  it("Rename with the button", async () => {
    const todo = await me.create({ title: "Buy milk" });
    await me.update({ id: todo.id, title: "Buy bread" });
    expect(await titles()).toEqual(["Buy bread"]);
  });
});

describe("Delete a todo", () => {
  it("Delete", async () => {
    const todo = await me.create({ title: "Buy bread" });
    await me.remove({ id: todo.id });
    expect(await titles()).toEqual([]);
  });
});

describe("Mark a todo done", () => {
  it("Toggle done", async () => {
    const todo = await me.create({ title: "Buy milk" });
    expect((await me.update({ id: todo.id, done: true })).done).toBe(true);
    expect((await me.list()).todos[0].done).toBe(true);
    expect((await me.update({ id: todo.id, done: false })).done).toBe(false);
    expect((await me.list()).todos[0].done).toBe(false);
  });
});

describe("Errors don't reveal internals", () => {
  it("A title the database can't store", async () => {
    const err = await errorOf(me.create({ title: "Buy\u0000eggs" }));
    expect(err.code).toBe(ErrCode.InvalidArgument);
    expect(await titles()).toEqual([]);
  });
});
