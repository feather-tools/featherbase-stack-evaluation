import { ErrCode } from "encore.dev/api";
import { SQLDatabase } from "encore.dev/storage/sqldb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { errorOf, resetData, signUp } from "./testing";

let me: Awaited<ReturnType<typeof signUp>>;

beforeEach(async () => {
  await resetData();
  me = await signUp("me@example.com");
});

describe("Set a priority", () => {
  it("Make it urgent", async () => {
    await me.create({ title: "Walk dog" });
    const milk = await me.create({ title: "Buy milk" });
    await me.update({ id: milk.id, done: true });
    await me.create({ title: "Pay rent" });

    const urgent = await me.update({ id: milk.id, priority: "high" });
    expect(urgent).toEqual({
      id: milk.id,
      title: "Buy milk",
      done: true,
      priority: "high",
      projectId: null,
      version: 3,
      createdBy: "me@example.com",
      updatedBy: "me@example.com",
    });
    expect((await me.list()).todos.map((t) => [t.title, t.priority])).toEqual([
      ["Pay rent", "normal"],
      ["Buy milk", "high"],
      ["Walk dog", "normal"],
    ]);
  });

  it("Add without choosing", async () => {
    const sam = await me.create({ title: "Call Sam" });
    expect(sam.priority).toBe("normal");
    expect((await me.list()).todos[0].priority).toBe("normal");
    expect((await me.create({ title: "Pay rent", priority: "low" })).priority).toBe("low");
  });
});

describe("The contract is enforced both ways", () => {
  it("A bad priority", async () => {
    const milk = await me.create({ title: "Buy milk" });
    const before = await me.list();
    const onAdd = await errorOf(me.create({ title: "Call Sam", priority: "urgent" as never }));
    const onChange = await errorOf(me.update({ id: milk.id, title: "Buy bread", priority: "urgent" as never }));
    for (const err of [onAdd, onChange]) {
      expect(err.code).toBe(ErrCode.InvalidArgument);
      expect(err.message).toMatch(/priority: .*expected "low", "normal", or "high"/);
    }
    expect(await me.list()).toEqual(before);
  });

  it("The server builds a bad response", async () => {
    await me.create({ title: "Buy milk" });
    // A bug: the query hands back a todo without a title.
    const spy = vi.spyOn(SQLDatabase.prototype, "queryAll").mockResolvedValueOnce([
      { id: 1, done: false, priority: "normal", created_by: null, updated_by: null },
    ]);
    const err = await errorOf(me.list());
    spy.mockRestore();
    expect(err.code).toBe(ErrCode.Internal);
    expect((await me.list()).todos.map((t) => t.title)).toEqual(["Buy milk"]);
  });
});
