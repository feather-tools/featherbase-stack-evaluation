import { FormEvent, KeyboardEvent, useEffect, useState } from "react";
import Client, { todo } from "./lib/client.ts";

// Encore serves this page, so the API is on the same origin. The Vite dev
// server (port 5202) talks to `encore run` on 8102 instead.
const client = new Client(
  import.meta.env.DEV ? "http://localhost:8102" : window.location.origin,
);

type Todo = todo.Todo;
type Filter = "all" | "open" | "done";
type Load = "loading" | "failed" | "loaded";

const EMPTY_MESSAGE: Record<Filter, string> = {
  all: "No todos yet.",
  open: "No open todos.",
  done: "No done todos.",
};

const button =
  "rounded-md px-3 py-1.5 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-40";
const primary = `${button} bg-indigo-600 text-white hover:bg-indigo-500`;
const secondary = `${button} text-gray-700 ring-1 ring-gray-300 hover:bg-gray-50`;
const input =
  "min-w-0 flex-1 rounded-md px-3 py-1.5 text-gray-900 ring-1 ring-gray-300 focus:outline-none focus:ring-2 focus:ring-indigo-600";

function App() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [load, setLoad] = useState<Load>("loading");
  const [filter, setFilter] = useState<Filter>("all");
  const [newTitle, setNewTitle] = useState("");
  const [editing, setEditing] = useState<{ id: number; title: string }>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    client.todo
      .list()
      .then(({ todos }) => {
        setTodos(todos);
        setLoad("loaded");
      })
      .catch(() => setLoad("failed"));
  }, []);

  async function save(action: () => Promise<void>, failure: string) {
    setError(undefined);
    try {
      await action();
    } catch {
      setError(failure);
    }
  }

  const replace = (saved: Todo) =>
    setTodos((ts) => ts.map((t) => (t.id === saved.id ? saved : t)));

  function add(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    save(async () => {
      const created = await client.todo.create({ title });
      setTodos((ts) => [created, ...ts]);
      setNewTitle("");
    }, "This title can't be saved.");
  }

  function rename(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const title = editing.title.trim();
    if (!title) return;
    save(async () => {
      replace(await client.todo.update(editing.id, { title }));
      setEditing(undefined);
    }, "This title can't be saved.");
  }

  function cancelOnEscape(e: KeyboardEvent) {
    if (e.key === "Escape") setEditing(undefined);
  }

  const toggle = (t: Todo) =>
    save(async () => {
      replace(await client.todo.update(t.id, { done: !t.done }));
    }, "Your change couldn't be saved.");

  const remove = (t: Todo) =>
    save(async () => {
      await client.todo.remove(t.id);
      setTodos((ts) => ts.filter((x) => x.id !== t.id));
    }, "Your change couldn't be saved.");

  const counts: Record<Filter, number> = {
    all: todos.length,
    open: todos.filter((t) => !t.done).length,
    done: todos.filter((t) => t.done).length,
  };
  const shown = todos.filter(
    (t) => filter === "all" || (filter === "done") === t.done,
  );

  return (
    <main className="mx-auto max-w-xl px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight text-gray-900">
        Todos
      </h1>

      <form onSubmit={add} className="mt-6 flex gap-2">
        <input
          aria-label="New todo title"
          className={input}
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="What needs doing?"
        />
        <button type="submit" className={primary} disabled={!newTitle.trim()}>
          Add
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="mt-6 flex gap-2" role="group" aria-label="Filter">
        {(["all", "open", "done"] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={filter === f ? primary : secondary}
          >
            {f[0].toUpperCase() + f.slice(1)} {load === "loaded" && counts[f]}
          </button>
        ))}
      </div>

      {load === "loading" && (
        <p role="status" className="mt-6 text-gray-500">
          Loading todos…
        </p>
      )}
      {load === "failed" && (
        <p role="alert" className="mt-6 text-red-700">
          Couldn't load todos.
        </p>
      )}
      {load === "loaded" && shown.length === 0 && (
        <p className="mt-6 text-gray-500">{EMPTY_MESSAGE[filter]}</p>
      )}

      {load === "loaded" && shown.length > 0 && (
        <ul aria-label="Todos" className="mt-4 divide-y divide-gray-200">
          {shown.map((t) => (
            <li key={t.id} className="flex items-center gap-3 py-3">
              {editing?.id === t.id ? (
                <form onSubmit={rename} className="flex flex-1 gap-2">
                  <input
                    aria-label="Todo title"
                    className={input}
                    value={editing.title}
                    autoFocus
                    onChange={(e) =>
                      setEditing({ id: t.id, title: e.target.value })
                    }
                    onKeyDown={cancelOnEscape}
                  />
                  <button
                    type="submit"
                    className={primary}
                    disabled={!editing.title.trim()}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => setEditing(undefined)}
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <>
                  <input
                    type="checkbox"
                    aria-label="Done"
                    className="h-4 w-4 accent-indigo-600"
                    checked={t.done}
                    onChange={() => toggle(t)}
                  />
                  <span
                    className={`flex-1 break-words ${t.done ? "text-gray-400 line-through" : "text-gray-900"}`}
                    onDoubleClick={() => setEditing({ id: t.id, title: t.title })}
                  >
                    {t.title}
                  </span>
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => setEditing({ id: t.id, title: t.title })}
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    className={secondary}
                    onClick={() => remove(t)}
                  >
                    Delete
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export default App;
