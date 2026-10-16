import { ErrCode } from "encore.dev/api";
import { beforeEach, describe, expect, it } from "vitest";
import { errorOf, resetData, signUp } from "./testing";

let me: Awaited<ReturnType<typeof signUp>>;
let sam: Awaited<ReturnType<typeof signUp>>;

beforeEach(async () => {
  await resetData();
  me = await signUp("me@example.com");
  sam = await signUp("sam@example.com");
});

describe("Star projects as tabs", () => {
  it("Pin a project", async () => {
    const home = await me.createProject({ title: "Home" });
    const errands = await me.createProject({ title: "Errands" });
    expect(await me.star(errands.id)).toEqual({ projectIds: [errands.id] });
    expect(await me.star(home.id)).toEqual({ projectIds: [errands.id, home.id] });
    // Starring again changes nothing, not even the order.
    expect(await me.star(errands.id)).toEqual({ projectIds: [errands.id, home.id] });
    expect(await me.listStars()).toEqual({ projectIds: [errands.id, home.id] });
  });

  it("Someone else's stars", async () => {
    const errands = await me.createProject({ title: "Errands" });
    await sam.star(errands.id);
    expect(await me.listStars()).toEqual({ projectIds: [] });
    expect(await sam.listStars()).toEqual({ projectIds: [errands.id] });
  });

  it("Unstarring removes the star without changing the project", async () => {
    const home = await me.createProject({ title: "Home" });
    await me.star(home.id);
    expect(await me.unstar(home.id)).toEqual({ projectIds: [] });
    expect(await me.unstar(home.id)).toEqual({ projectIds: [] });
    expect((await me.listProjects()).projects).toEqual([home]);
  });

  it("Deleting a project removes its stars", async () => {
    const home = await me.createProject({ title: "Home" });
    await me.star(home.id);
    await sam.star(home.id);
    await me.deleteProject({ id: home.id });
    expect(await me.listStars()).toEqual({ projectIds: [] });
    expect(await sam.listStars()).toEqual({ projectIds: [] });
  });

  it("A project that doesn't exist can't be starred", async () => {
    for (const id of [999999, 1.5, 0, -1]) {
      expect([id, (await errorOf(me.star(id))).code]).toEqual([id, ErrCode.NotFound]);
    }
    expect(await me.listStars()).toEqual({ projectIds: [] });
  });
});
