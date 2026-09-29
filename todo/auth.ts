import { api, APIError, Cookie, Gateway } from "encore.dev/api";
import { authHandler } from "encore.dev/auth";
import log from "encore.dev/log";
import { IsEmail, MinLen } from "encore.dev/validate";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { getAuthData } from "~encore/auth";
import { db } from "./db";
import { probeDatabase, requireDatabase, unavailable } from "./health";

const SESSION_DAYS = 30;

export interface User {
  id: number;
  email: string;
}

// What every signed-in request knows about its caller.
export interface AuthData {
  userID: string;
  email: string;
  // Hash of this session's token, so sign-out can end it.
  sessionHash: string;
}

interface AuthParams {
  session?: Cookie<"session">;
}

interface Credentials {
  email: string & IsEmail;
  password: string & MinLen<8>;
}

interface SignInRequest {
  email: string;
  password: string;
}

interface SessionResponse {
  user: User;
  session: Cookie<"session">;
}

// `signedOut` gives the body something to hold: the generated client parses
// every typed response as JSON, and a cookie-only response has an empty body.
interface SignOutResponse {
  signedOut: true;
  session: Cookie<"session">;
}

// ---- Passwords: scrypt with a random salt, stored as "scrypt$salt$hash". ----

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [, salt, hash] = stored.split("$");
  const expected = Buffer.from(hash, "base64");
  const actual = await scryptAsync(password, Buffer.from(salt, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

// Compared against when the email is unknown, so both failures take as long.
const noUserHash = hashPassword(randomBytes(16).toString("hex"));

// ---- Sessions: the cookie holds a random token; only its hash is stored. ----

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

function sessionCookie(value: string, maxAgeSeconds: number): Cookie<"session"> {
  return { value, httpOnly: true, sameSite: "Lax", path: "/", maxAge: maxAgeSeconds };
}

async function startSession(user: User): Promise<SessionResponse> {
  const token = randomBytes(32).toString("base64url");
  await db.exec`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${tokenHash(token)}, ${user.id}, now() + make_interval(days => ${SESSION_DAYS}))`;
  return { user, session: sessionCookie(token, SESSION_DAYS * 24 * 60 * 60) };
}

const normalEmail = (email: string) => email.trim().toLowerCase();

// Auth handlers run outside service middleware, so this one does its own
// outage check and hides unexpected errors itself.
export const auth = authHandler<AuthParams, AuthData>(async (params) => {
  await requireDatabase();
  try {
    return await authenticate(params);
  } catch (err) {
    if (err instanceof APIError) throw err;
    log.error(err, "auth handler failed");
    if (!(await probeDatabase({ fresh: true }))) throw unavailable();
    throw APIError.internal("the request could not be completed");
  }
});

async function authenticate({ session }: AuthParams): Promise<AuthData> {
  if (!session?.value) throw APIError.unauthenticated("not signed in");
  const sessionHash = tokenHash(session.value);
  const row = await db.queryRow<{ id: number; email: string }>`
    SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${sessionHash} AND s.expires_at > now()`;
  if (!row) throw APIError.unauthenticated("not signed in");
  return { userID: String(row.id), email: row.email, sessionHash };
}

export const gateway = new Gateway({ authHandler: auth });

// Creates an account and signs it in.
export const signup = api(
  { expose: true, method: "POST", path: "/auth/signup" },
  async ({ email, password }: Credentials): Promise<SessionResponse> => {
    const passwordHash = await hashPassword(password);
    const user = await db.queryRow<User>`
      INSERT INTO users (email, password_hash) VALUES (${normalEmail(email)}, ${passwordHash})
      ON CONFLICT (email) DO NOTHING
      RETURNING id, email`;
    if (!user) throw APIError.alreadyExists("That email is already taken.");
    return startSession(user);
  },
);

// Signs in with an email and password.
export const signin = api(
  { expose: true, method: "POST", path: "/auth/signin" },
  async ({ email, password }: SignInRequest): Promise<SessionResponse> => {
    const row = await db.queryRow<User & { password_hash: string }>`
      SELECT id, email, password_hash FROM users WHERE email = ${normalEmail(email)}`;
    const matches = await passwordMatches(password, row?.password_hash ?? (await noUserHash));
    if (!row || !matches) throw APIError.unauthenticated("Wrong email or password.");
    return startSession({ id: row.id, email: row.email });
  },
);

// Ends this session, if there is one, and clears its cookie. Encore runs the
// auth handler here too, so a valid session shows up in the auth data.
export const signout = api(
  { expose: true, method: "POST", path: "/auth/signout" },
  async (): Promise<SignOutResponse> => {
    const signedIn = getAuthData();
    if (signedIn) await db.exec`DELETE FROM sessions WHERE token_hash = ${signedIn.sessionHash}`;
    return { signedOut: true, session: sessionCookie("", 0) };
  },
);

// The signed-in person.
export const me = api(
  { expose: true, method: "GET", path: "/auth/me", auth: true },
  async (): Promise<User> => {
    const { userID, email } = getAuthData()!;
    return { id: Number(userID), email };
  },
);
