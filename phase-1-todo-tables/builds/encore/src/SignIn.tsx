import { ListTodoIcon } from "lucide-react";
import { FormEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { client, ErrCode, hasCode } from "./api.ts";
import type { todo } from "./lib/client.ts";

const MESSAGES: Partial<Record<ErrCode, string>> = {
  [ErrCode.Unauthenticated]: "Wrong email or password.",
  [ErrCode.AlreadyExists]: "That email is already taken.",
  [ErrCode.InvalidArgument]: "Enter an email address and a password of at least 8 characters.",
};

// Busy, not disabled: a disabled button drops keyboard focus.
const BUSY = "aria-disabled:cursor-wait aria-disabled:opacity-50";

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
    <main className="flex min-h-svh items-center justify-center bg-muted/40 px-4 py-12">
      <div className="w-full max-w-sm rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <ListTodoIcon aria-hidden className="size-6" />
          Todos
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">Sign in to see the list.</p>
        <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Email
            <Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Password
            <Input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" data-action="signin" className={`flex-1 ${BUSY}`} aria-disabled={pending || undefined}>
              Sign in
            </Button>
            <Button
              type="submit"
              data-action="signup"
              variant="outline"
              className={`flex-1 ${BUSY}`}
              aria-disabled={pending || undefined}
            >
              Create account
            </Button>
          </div>
        </form>
      </div>
    </main>
  );
}
