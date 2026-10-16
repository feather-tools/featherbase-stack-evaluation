import { ErrCode } from "encore.dev/api";
import { beforeEach, describe, expect, it } from "vitest";
import { todo } from "~encore/clients";
// Direct calls return the session cookie; calls through `~encore/clients` drop
// response cookies (they are HTTP-level), so the cookie itself is checked by the
// browser tests.
import { auth, signin, signup } from "./auth";
import { db } from "./db";
import { errorOf, resetData, signUp } from "./testing";

beforeEach(resetData);

describe("Sign up", () => {
  it("Create an account", async () => {
    const { user, session } = await signup({ email: "sam@example.com", password: "correct horse" });
    expect(user).toEqual({ id: user.id, email: "sam@example.com" });
    // The new session is a working sign-in.
    expect(await auth({ session })).toEqual({
      userID: String(user.id),
      email: "sam@example.com",
      sessionHash: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });

  it("Email already used", async () => {
    await todo.signup({ email: "sam@example.com", password: "correct horse" });
    const err = await errorOf(todo.signup({ email: "Sam@Example.com", password: "another one" }));
    expect(err.code).toBe(ErrCode.AlreadyExists);
    expect(err.message).toBe("That email is already taken.");
    const rows = await db.queryAll<{ email: string }>`SELECT email FROM users`;
    expect(rows).toEqual([{ email: "sam@example.com" }]);
  });
});

describe("Sign in and out", () => {
  it("Sign in", async () => {
    const { user } = await todo.signup({ email: "sam@example.com", password: "correct horse" });
    const signedIn = await signin({ email: "sam@example.com", password: "correct horse" });
    expect(signedIn.user).toEqual(user);
    expect((await auth({ session: signedIn.session }))!.email).toBe("sam@example.com");
  });

  it("Wrong password", async () => {
    await todo.signup({ email: "sam@example.com", password: "correct horse" });
    for (const [email, password] of [
      ["sam@example.com", "wrong horse"],
      ["nobody@example.com", "correct horse"],
    ]) {
      const err = await errorOf(todo.signin({ email, password }));
      expect(err.code).toBe(ErrCode.Unauthenticated);
      expect(err.message).toBe("Wrong email or password.");
    }
  });

  it("Signing out ends the session", async () => {
    const { session } = await signup({ email: "sam@example.com", password: "correct horse" });
    const signedIn = (await auth({ session }))!;
    expect(await todo.signout({ authData: signedIn })).toEqual({ signedOut: true });
    expect((await errorOf(auth({ session }))).code).toBe(ErrCode.Unauthenticated);
  });
});

describe("The API needs sign-in too", () => {
  it("API without signing in", async () => {
    const err = await errorOf(todo.list());
    expect(err.code).toBe(ErrCode.Unauthenticated);
  });
});

describe("Passwords are never exposed", () => {
  it("Look for my password", async () => {
    const password = "correct horse battery";
    const up = await signup({ email: "sam@example.com", password });
    const inResponse = await signin({ email: "sam@example.com", password });
    for (const res of [up, inResponse]) expect(JSON.stringify(res)).not.toContain(password);

    const row = await db.queryRow<{ password_hash: string }>`SELECT password_hash FROM users`;
    expect(row!.password_hash).toMatch(/^scrypt\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(row!.password_hash).not.toContain(password);
  });
});

describe("Show who did what", () => {
  it("Someone else changes my todo", async () => {
    const me = await signUp("me@example.com");
    const them = await signUp("them@example.com");
    const milk = await me.create({ title: "Buy milk" });
    expect(milk).toEqual({
      id: milk.id,
      title: "Buy milk",
      done: false,
      priority: "normal",
      projectId: null,
      version: 1,
      createdBy: "me@example.com",
      updatedBy: "me@example.com",
    });
    await them.update({ id: milk.id, title: "Buy oat milk" });
    expect((await me.list()).todos).toEqual([
      {
        id: milk.id,
        title: "Buy oat milk",
        done: false,
        priority: "normal",
        projectId: null,
        version: 2,
        createdBy: "me@example.com",
        updatedBy: "them@example.com",
      },
    ]);
  });

  it("Todos from before accounts", async () => {
    await db.exec`INSERT INTO todos (title, done) VALUES ('Walk dog', true)`;
    const me = await signUp();
    const [old] = (await me.list()).todos;
    expect(old).toEqual({
      id: old.id,
      title: "Walk dog",
      done: true,
      priority: "normal",
      projectId: null,
      version: 1,
      createdBy: null,
      updatedBy: null,
    });
  });
});
