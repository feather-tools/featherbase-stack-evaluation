import { ErrCode } from "encore.dev/api";
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { SCHEMA_VERSION } from "./health";
import { errorOf, resetData, signUp } from "./testing";

let me: Awaited<ReturnType<typeof signUp>>;
let sam: Awaited<ReturnType<typeof signUp>>;

beforeEach(async () => {
  await resetData();
  me = await signUp("me@example.com");
  sam = await signUp("sam@example.com");
});

describe("Competing edits are caught", () => {
  it("Someone saved first", async () => {
    const milk = await me.create({ title: "Buy milk" });
    // Both opened it at version 1; Sam saves first.
    const samsSave = await sam.update({ id: milk.id, version: 1, title: "Buy oat milk" });
    const err = await errorOf(me.update({ id: milk.id, version: 1, title: "Buy whole milk" }));
    expect(err.code).toBe(ErrCode.Aborted);
    expect(err.details).toEqual({ current: samsSave });
    expect((await me.list()).todos[0].title).toBe("Buy oat milk");

    // Saving mine anyway, deliberately, against Sam's version.
    const mine = await me.update({ id: milk.id, version: samsSave.version, title: "Buy whole milk" });
    expect([mine.title, mine.version, mine.updatedBy]).toEqual(["Buy whole milk", 3, "me@example.com"]);
  });

  it("Someone deleted it", async () => {
    const milk = await me.create({ title: "Buy milk" });
    await sam.remove({ id: milk.id });
    const err = await errorOf(me.update({ id: milk.id, version: 1, title: "Buy oat milk" }));
    expect(err.code).toBe(ErrCode.NotFound);
    expect((await me.list()).todos).toEqual([]);
  });
});

describe("No duplicates from lost replies", () => {
  it("The reply is lost", async () => {
    const first = await me.create({ title: "Buy milk", key: "add-1" });
    const retry = await me.create({ title: "Buy milk", key: "add-1" });
    expect(retry).toEqual(first);
    expect((await me.list()).todos.map((t) => t.title)).toEqual(["Buy milk"]);
  });

  it("Resending an add after its todo was deleted doesn't recreate it", async () => {
    const milk = await me.create({ title: "Buy milk", key: "add-1" });
    await sam.remove({ id: milk.id });
    const err = await errorOf(me.create({ title: "Buy milk", key: "add-1" }));
    expect([err.code, err.message]).toEqual([ErrCode.NotFound, "That todo was deleted."]);
    expect((await me.list()).todos).toEqual([]);
    // A new add of the same title, with a new key, is fine.
    expect((await me.create({ title: "Buy milk", key: "add-2" })).title).toBe("Buy milk");
  });

  it("A retried change is not a conflict", async () => {
    const milk = await me.create({ title: "Buy milk" });
    const saved = await me.update({ id: milk.id, version: 1, title: "Buy oat milk", key: "change-1" });
    const retry = await me.update({ id: milk.id, version: 1, title: "Buy oat milk", key: "change-1" });
    expect(retry).toEqual(saved);
    expect(saved.version).toBe(2);
    // Another change with a stale version is still a conflict.
    const err = await errorOf(me.update({ id: milk.id, version: 1, title: "Buy milk", key: "change-2" }));
    expect(err.code).toBe(ErrCode.Aborted);
  });
});

describe("Competing edits are caught: versions", () => {
  it("A version that isn't a whole number from 1 to 2147483647 is refused", async () => {
    const milk = await me.create({ title: "Buy milk" });
    for (const version of [1.5, 1e30, 2 ** 31, 0, -1]) {
      const err = await errorOf(me.update({ id: milk.id, version, title: "Buy bread" }));
      expect([version, err.code]).toEqual([version, ErrCode.InvalidArgument]);
    }
    const err = await errorOf(me.update({ id: milk.id, version: 2 ** 31 - 1, title: "Buy bread" }));
    expect(err.code).toBe(ErrCode.Aborted);
    expect((await me.list()).todos.map((t) => [t.title, t.version])).toEqual([["Buy milk", 1]]);
  });
});

describe("Readiness reflects the database", () => {
  it("SCHEMA_VERSION is the newest migration", () => {
    const newest = Math.max(
      ...fs.readdirSync(path.join(import.meta.dirname, "migrations")).map((f) => Number(f.split("_")[0])),
    );
    expect(SCHEMA_VERSION).toBe(newest);
  });
});
