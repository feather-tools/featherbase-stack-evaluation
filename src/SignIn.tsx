import { FormEvent, useRef, useState } from "react";
import { client, ErrCode, hasCode } from "./api.ts";
import { input, primary, secondary } from "./styles.ts";
import type { todo } from "./lib/client.ts";

const MESSAGES: Partial<Record<ErrCode, string>> = {
  [ErrCode.Unauthenticated]: "Wrong email or password.",
  [ErrCode.AlreadyExists]: "That email is already taken.",
  [ErrCode.InvalidArgument]: "Enter an email address and a password of at least 8 characters.",
};

// Sign in, or create an account, with an email and a password.
export default function SignIn({ onSignedIn }: { onSignedIn: (user: todo.User) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy.current) return;
    const submitter = (e.nativeEvent as SubmitEvent).submitter;
    const action = submitter?.dataset.action === "signup" ? client.todo.signup : client.todo.signin;
    busy.current = true;
    setPending(true);
    setError(undefined);
    try {
      const { user } = await action({ email, password });
      onSignedIn(user);
    } catch (err) {
      const code = Object.values(ErrCode).find((c) => hasCode(err, c));
      setError((code && MESSAGES[code]) ?? "Couldn't sign in. Try again.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <main className="mx-auto max-w-sm px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight text-gray-900">Todos</h1>
      <p className="mt-2 text-gray-600">Sign in to see the list.</p>
      <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
          Email
          <input
            type="email"
            autoComplete="username"
            className={input}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
          Password
          <input
            type="password"
            autoComplete="current-password"
            className={input}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          {/* Busy, not disabled: a disabled button drops keyboard focus. */}
          <button type="submit" data-action="signin" className={primary} aria-disabled={pending || undefined}>
            Sign in
          </button>
          <button type="submit" data-action="signup" className={secondary} aria-disabled={pending || undefined}>
            Create account
          </button>
        </div>
      </form>
    </main>
  );
}
