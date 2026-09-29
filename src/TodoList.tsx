import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { client, isSignedOut } from "./api.ts";
import { input, primary, secondary, select } from "./styles.ts";
import type { todo } from "./lib/client.ts";

type Todo = todo.Todo;
type Priority = todo.Priority;

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
];
type Filter = "all" | "open" | "done";
type Load = "loading" | "failed" | "loaded";

const EMPTY_MESSAGE: Record<Filter, string> = {
  all: "No todos yet.",
  open: "No open todos.",
  done: "No done todos.",
};

interface Props {
  user: todo.User;
  onSignedOut: () => void;
}

export default function TodoList({ user, onSignedOut }: Props) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [load, setLoad] = useState<Load>("loading");
  const [filter, setFilter] = useState<Filter>("all");
  const [newTitle, setNewTitle] = useState("");
  const [newPriority, setNewPriority] = useState<Priority>("normal");
  const [editing, setEditing] = useState<{ id: number; title: string }>();
  const [error, setError] = useState<string>();
  // One save per submit: refs, so a second Enter in the same tick sees them.
  const adding = useRef(false);
  const [addPending, setAddPending] = useState(false);
  const renaming = useRef(false);
  const [renamePending, setRenamePending] = useState(false);

  useEffect(() => {
    client.todo
      .list()
      .then(({ todos }) => {
        setTodos(todos);
        setLoad("loaded");
      })
      .catch((err) => (isSignedOut(err) ? onSignedOut() : setLoad("failed")));
  }, [onSignedOut]);

  async function save(action: () => Promise<void>, failure: string) {
    setError(undefined);
    try {
      await action();
    } catch (err) {
      if (isSignedOut(err)) onSignedOut();
      else setError(failure);
    }
  }

  async function signOut() {
    await client.todo.signout().catch(() => undefined);
    onSignedOut();
  }

  const replace = (saved: Todo) =>
    setTodos((ts) => ts.map((t) => (t.id === saved.id ? saved : t)));

  function add(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || adding.current) return;
    adding.current = true;
    setAddPending(true);
    save(async () => {
      const created = await client.todo.create({ title, priority: newPriority });
      setTodos((ts) => [created, ...ts]);
      // Keep anything typed while the add was on its way.
      setNewTitle((typed) => (typed.trim() === title ? "" : typed));
      setNewPriority("normal");
    }, "This title can't be saved.").finally(() => {
      adding.current = false;
      setAddPending(false);
    });
  }

  function rename(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const title = editing.title.trim();
    if (!title || renaming.current) return;
    renaming.current = true;
    setRenamePending(true);
    save(async () => {
      replace(await client.todo.update(editing.id, { title }));
      setEditing(undefined);
    }, "This title can't be saved.").finally(() => {
      renaming.current = false;
      setRenamePending(false);
    });
  }

  function cancelOnEscape(e: KeyboardEvent) {
    if (e.key === "Escape") setEditing(undefined);
  }

  const toggle = (t: Todo) =>
    save(async () => {
      replace(await client.todo.update(t.id, { done: !t.done }));
    }, "Your change couldn't be saved.");

  const prioritize = (t: Todo, priority: Priority) =>
    save(async () => {
      replace(await client.todo.update(t.id, { priority }));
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
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-3xl font-semibold tracking-tight text-gray-900">
          Todos
        </h1>
        <p className="text-sm text-gray-600">Signed in as {user.email}</p>
        <button type="button" className={secondary} onClick={signOut}>
          Sign out
        </button>
      </header>

      <form onSubmit={add} className="mt-6 flex gap-2">
        <input
          aria-label="New todo title"
          className={input}
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="What needs doing?"
        />
        <select
          aria-label="New todo priority"
          className={select}
          value={newPriority}
          onChange={(e) => setNewPriority(e.target.value as Priority)}
        >
          {PRIORITIES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className={primary}
          disabled={!newTitle.trim() || addPending}
        >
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
                    disabled={!editing.title.trim() || renamePending}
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
                  <div className="min-w-0 flex-1">
                    <span
                      data-part="title"
                      className={`block break-words ${t.done ? "text-gray-400 line-through" : "text-gray-900"}`}
                      onDoubleClick={() => setEditing({ id: t.id, title: t.title })}
                    >
                      {t.title}
                    </span>
                    {t.createdBy && (
                      <p className="text-xs text-gray-500">Created by {t.createdBy}</p>
                    )}
                    {t.updatedBy && (
                      <p className="text-xs text-gray-500">Last changed by {t.updatedBy}</p>
                    )}
                  </div>
                  <select
                    aria-label="Priority"
                    className={select}
                    value={t.priority}
                    onChange={(e) => prioritize(t, e.target.value as Priority)}
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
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
