import { ErrCode } from "encore.dev/api";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { errorOf, resetData, signUp } from "./testing";

let me: Awaited<ReturnType<typeof signUp>>;

beforeEach(async () => {
  await resetData();
  me = await signUp("me@example.com");
});

describe("Manage projects", () => {
  it("Create a project", async () => {
    const home = await me.createProject({ title: "  Home " });
    expect(home).toEqual({ id: home.id, title: "Home" });
    expect(await me.listProjects()).toEqual({ projects: [home] });
  });

  it("Rename and delete a project", async () => {
    const home = await me.createProject({ title: "Home" });
    expect(await me.renameProject({ id: home.id, title: "House" })).toEqual({ id: home.id, title: "House" });
    await me.deleteProject({ id: home.id });
    expect(await me.listProjects()).toEqual({ projects: [] });
  });
});

describe("Put todos in projects", () => {
  it("Move a todo", async () => {
    const home = await me.createProject({ title: "Home" });
    const errands = await me.createProject({ title: "Errands" });
    const milk = await me.create({ title: "Buy milk", priority: "high", projectId: home.id });
    await me.update({ id: milk.id, done: true });
    const moved = await me.update({ id: milk.id, projectId: errands.id });
    expect(moved).toEqual({ ...milk, projectId: errands.id, done: true, version: 3 });
  });

  it("Take a todo out of its project", async () => {
    const home = await me.createProject({ title: "Home" });
    const milk = await me.create({ title: "Buy milk", projectId: home.id });
    expect((await me.update({ id: milk.id, projectId: null })).projectId).toBeNull();
    // Leaving projectId out leaves the project alone.
    await me.update({ id: milk.id, projectId: home.id });
    expect((await me.update({ id: milk.id, title: "Buy oat milk" })).projectId).toBe(home.id);
  });

  it("Existing todos start without a project", async () => {
    await db.exec`INSERT INTO todos (title) VALUES ('Walk dog')`;
    expect((await me.list()).todos.map((t) => t.projectId)).toEqual([null]);
  });

  it("A project that no longer exists is refused", async () => {
    const home = await me.createProject({ title: "Home" });
    await me.deleteProject({ id: home.id });
    const err = await errorOf(me.create({ title: "Buy milk", projectId: home.id }));
    expect([err.code, err.message]).toEqual([ErrCode.FailedPrecondition, "That project doesn't exist any more."]);
    expect((await me.list()).todos).toEqual([]);
  });
});

describe("Keep projects that still have todos", () => {
  it("Delete a busy project", async () => {
    const errands = await me.createProject({ title: "Errands" });
    const milk = await me.create({ title: "Buy milk", projectId: errands.id });
    const err = await errorOf(me.deleteProject({ id: errands.id }));
    expect([err.code, err.message]).toEqual([
      ErrCode.FailedPrecondition,
      "This project still has todos. Move or delete them first.",
    ]);
    expect(await me.listProjects()).toEqual({ projects: [errands] });
    expect((await me.list()).todos).toEqual([milk]);
  });
});

describe("Titles follow clear rules", () => {
  it("A title that's too long", async () => {
    const tooLong = "a".repeat(201);
    const home = await me.createProject({ title: "Home" });
    const milk = await me.create({ title: "Buy milk" });
    for (const attempt of [
      () => me.create({ title: tooLong }),
      () => me.update({ id: milk.id, title: tooLong }),
      () => me.createProject({ title: tooLong }),
      () => me.renameProject({ id: home.id, title: tooLong }),
    ]) {
      const err = await errorOf(attempt());
      expect([err.code, err.message, err.details]).toEqual([
        ErrCode.InvalidArgument,
        "Titles can be at most 200 characters.",
        { rule: "too-long" },
      ]);
    }
    expect((await me.list()).todos.map((t) => t.title)).toEqual(["Buy milk"]);
    expect((await me.listProjects()).projects.map((p) => p.title)).toEqual(["Home"]);
  });

  it("Emoji count as characters", async () => {
    const title = "🍎".repeat(10) + "b".repeat(180) + "👩‍👩‍👧".slice(0, 2) + "c".repeat(8);
    expect([...title].length).toBe(199);
    const exactly200 = title + "🥛";
    const saved = await me.create({ title: exactly200 });
    expect(saved.title).toBe(exactly200);
    expect((await me.createProject({ title: exactly200 })).title).toBe(exactly200);
    expect((await errorOf(me.create({ title: exactly200 + "🥛" }))).details).toEqual({ rule: "too-long" });
  });

  it("A title with a line break inside is refused", async () => {
    for (const title of ["Buy\nmilk", "Buy\r\nmilk", "Buy milk"]) {
      const err = await errorOf(me.create({ title }));
      expect([err.code, err.message]).toEqual([ErrCode.InvalidArgument, "Titles can't contain line breaks."]);
    }
    // Line breaks at either end are trimmed away.
    expect((await me.create({ title: "\nBuy milk\n" })).title).toBe("Buy milk");
  });

  it("Existing titles that break the rules are listed, not changed", async () => {
    const long = "x".repeat(250);
    await db.exec`INSERT INTO todos (title) VALUES (${long}), ('Buy' || chr(10) || 'milk'), ('Walk dog')`;
    const before = (await me.list()).todos;
    const { problems } = await me.titleProblems();
    expect(problems).toEqual([
      { id: problems[0].id, title: long, rule: "too-long" },
      { id: problems[1].id, title: "Buy\nmilk", rule: "line-break" },
    ]);
    expect((await me.list()).todos).toEqual(before);
    // They can still be marked done, and fixed by renaming.
    await me.update({ id: problems[0].id, done: true });
    await me.update({ id: problems[1].id, title: "Buy milk" });
    expect((await me.titleProblems()).problems.map((p) => p.id)).toEqual([problems[0].id]);
  });
});
