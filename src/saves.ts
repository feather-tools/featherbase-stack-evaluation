import { APIError, ErrCode, type todo } from "./lib/client.ts";

// What became of a save that threw, from the UI's point of view.
export type Outcome =
  | { kind: "signed-out" }
  // Someone else changed it first; `current` is their version.
  | { kind: "conflict"; current: todo.Todo }
  // It no longer exists.
  | { kind: "gone" }
  // The input breaks a rule; fix it and save again.
  | { kind: "invalid"; message: string }
  // Well-formed, but the data doesn't allow it (e.g. a project with todos).
  | { kind: "refused"; message: string }
  // Not saved for a reason that may pass: offer Retry.
  | { kind: "failed"; message: string };

export function outcomeOf(err: unknown): Outcome {
  if (!(err instanceof APIError)) return { kind: "failed", message: "Not saved: couldn't reach the server." };
  switch (err.code) {
    case ErrCode.Unauthenticated:
      return { kind: "signed-out" };
    case ErrCode.Aborted:
      return { kind: "conflict", current: (err.details as { current: todo.Todo }).current };
    case ErrCode.NotFound:
      return { kind: "gone" };
    case ErrCode.InvalidArgument:
      // Title rules come with details.rule and a message meant for people;
      // anything else (e.g. a NUL character) gets a plain one.
      return { kind: "invalid", message: err.details?.rule ? err.message : "This title can't be saved." };
    case ErrCode.FailedPrecondition:
      return { kind: "refused", message: err.message };
    case ErrCode.Unavailable:
      return { kind: "failed", message: err.message };
    default:
      return { kind: "failed", message: "Not saved: something went wrong on the server." };
  }
}

// One key per intended save; Retry sends the same one, so the server can
// tell a repeat from a new save.
export const newKey = () => crypto.randomUUID();

// A message about a save, with Retry when trying again might work.
export interface Problem {
  message: string;
  retry?: () => void;
}

// What to show for an outcome that isn't specific to where it happened.
export function problemFor(o: Exclude<Outcome, { kind: "signed-out" | "conflict" | "gone" }>, retry: () => void): Problem {
  return { message: o.message, retry: o.kind === "failed" ? retry : undefined };
}
