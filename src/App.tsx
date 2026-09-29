import { useEffect, useState } from "react";
import { client, isSignedOut } from "./api.ts";
import SignIn from "./SignIn.tsx";
import TodoList from "./TodoList.tsx";
import type { todo } from "./lib/client.ts";

type Session =
  | { state: "checking" }
  | { state: "failed" }
  | { state: "signed-out" }
  // justSignedIn: focus goes to the add box once the list shows.
  | { state: "signed-in"; user: todo.User; justSignedIn?: boolean };

// Shows the list to a signed-in person, and the sign-in form to anyone else.
function App() {
  const [session, setSession] = useState<Session>({ state: "checking" });

  useEffect(() => {
    client.todo
      .me()
      .then((user) => setSession({ state: "signed-in", user }))
      .catch((err) => setSession({ state: isSignedOut(err) ? "signed-out" : "failed" }));
  }, []);

  const signedOut = () => setSession({ state: "signed-out" });

  switch (session.state) {
    case "checking":
      return (
        <p role="status" className="mx-auto max-w-xl px-4 py-12 text-gray-500">
          Loading…
        </p>
      );
    case "failed":
      return (
        <p role="alert" className="mx-auto max-w-xl px-4 py-12 text-red-700">
          Couldn't reach the app. Reload to try again.
        </p>
      );
    case "signed-out":
      return <SignIn onSignedIn={(user) => setSession({ state: "signed-in", user, justSignedIn: true })} />;
    case "signed-in":
      return <TodoList user={session.user} onSignedOut={signedOut} justSignedIn={session.justSignedIn} />;
  }
}

export default App;
