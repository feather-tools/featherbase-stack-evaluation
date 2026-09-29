import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api.ts";
import type { todo } from "./lib/client.ts";
import Projects, { type View } from "./Projects.tsx";
import { ProblemMessage } from "./Problem.tsx";
import { newKey, outcomeOf, problemFor, type Problem } from "./saves.ts";
import { input, primary, secondary, select } from "./styles.ts";

type Todo = todo.Todo;
type Priority = todo.Priority;
type Filter = "all" | "open" | "done";
type Load = "loading" | "failed" | "loaded";

const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "low", label: "Low" },
  { value: "normal", label: "Normal" },
  { value: "high", label: "High" },
];

const EMPTY_MESSAGE: Record<Filter, string> = {
  all: "No todos yet.",
  open: "No open todos.",
  done: "No done todos.",
};

const RULE_TEXT: Record<todo.TitleRule, string> = {
  "blank": "is blank",
  "too-long": "is longer than 200 characters",
  "line-break": "has a line break",
};

const CONFLICT = "Someone else changed this todo, so your change wasn't saved.";

interface Editing {
  id: number;
  title: string;
  // The version I opened; a save against an older one is refused.
  version: number;
  key: string;
  // Their version, when someone else saved first.
  theirs?: Todo;
  gone?: boolean;
  problem?: Problem;
}

interface Props {
  user: todo.User;
  onSignedOut: () => void;
}

export default function TodoList({ user, onSignedOut }: Props) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [projects, setProjects] = useState<todo.Project[]>([]);
  const [titleIssues, setTitleIssues] = useState<todo.TitleProblem[]>([]);
  const [load, setLoad] = useState<Load>("loading");
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<View>("all");
  const [newTitle, setNewTitle] = useState("");
  const [newPriority, setNewPriority] = useState<Priority>("normal");
  const [addProblem, setAddProblem] = useState<Problem>();
  const [editing, setEditing] = useState<Editing>();
  const [rowProblems, setRowProblems] = useState<Record<number, Problem | undefined>>({});
  const [notice, setNotice] = useState<string>();
  // One save per submit: refs, so a second Enter in the same tick sees them.
  const adding = useRef(false);
  const [addPending, setAddPending] = useState(false);
  const renaming = useRef(false);
  const [renamePending, setRenamePending] = useState(false);
  // Todos with a save on its way; their controls wait for it.
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());

  useEffect(() => {
    Promise.all([client.todo.list(), client.todo.listProjects(), client.todo.titleProblems()])
      .then(([{ todos }, { projects }, { problems }]) => {
        setTodos(todos);
        setProjects(projects);
        setTitleIssues(problems);
        setLoad("loaded");
      })
      .catch((err) => (outcomeOf(err).kind === "signed-out" ? onSignedOut() : setLoad("failed")));
  }, [onSignedOut]);

  const replace = useCallback((saved: Todo) => {
    setTodos((ts) => ts.map((t) => (t.id === saved.id ? saved : t)));
    setTitleIssues((issues) => issues.filter((i) => i.id !== saved.id || i.title === saved.title));
  }, []);
  const drop = (id: number) => {
    setTodos((ts) => ts.filter((t) => t.id !== id));
    setTitleIssues((issues) => issues.filter((i) => i.id !== id));
  };
  const setRowProblem = (id: number, problem?: Problem) => setRowProblems((ps) => ({ ...ps, [id]: problem }));
  const setBusyFor = (id: number, on: boolean) =>
    setBusy((b) => {
      const next = new Set(b);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  async function signOut() {
    await client.todo.signout().catch(() => undefined);
    onSignedOut();
  }

  // ---- Adding ----

  interface AddAttempt {
    key: string;
    title: string;
    priority: Priority;
    projectId: number | null;
  }

  function add(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || adding.current) return;
    runAdd({ key: newKey(), title, priority: newPriority, projectId: typeof view === "number" ? view : null });
  }

  async function runAdd(attempt: AddAttempt) {
    if (adding.current) return;
    adding.current = true;
    setAddPending(true);
    setAddProblem(undefined);
    setNotice(undefined);
    try {
      const created = await client.todo.create(attempt);
      setTodos((ts) => (ts.some((t) => t.id === created.id) ? ts : [created, ...ts]));
      // Keep anything typed while the add was on its way.
      setNewTitle((typed) => (typed.trim() === attempt.title ? "" : typed));
      setNewPriority("normal");
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") onSignedOut();
      else if (o.kind === "conflict" || o.kind === "gone") setAddProblem({ message: "Your todo wasn't saved." });
      else setAddProblem(problemFor(o, () => runAdd(attempt)));
    } finally {
      adding.current = false;
      setAddPending(false);
    }
  }

  // ---- Renaming ----

  const startRename = (t: Todo) => setEditing({ id: t.id, title: t.title, version: t.version, key: newKey() });

  function rename(e: FormEvent) {
    e.preventDefault();
    if (editing && !editing.gone) runRename(editing);
  }

  async function runRename(ed: Editing) {
    const title = ed.title.trim();
    if (!title || renaming.current) return;
    renaming.current = true;
    setRenamePending(true);
    setEditing({ ...ed, problem: undefined });
    try {
      replace(await client.todo.update(ed.id, { version: ed.version, title, key: ed.key }));
      setEditing(undefined);
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") onSignedOut();
      else if (o.kind === "conflict") {
        replace(o.current);
        setEditing((cur) => cur && { ...cur, theirs: o.current });
      } else if (o.kind === "gone") setEditing((cur) => cur && { ...cur, gone: true, theirs: undefined });
      else setEditing((cur) => cur && { ...cur, problem: problemFor(o, () => runRename(ed)) });
    } finally {
      renaming.current = false;
      setRenamePending(false);
    }
  }

  // Deliberately save over their change: against their version, as a new save.
  function saveMineAnyway() {
    if (!editing?.theirs) return;
    runRename({ ...editing, version: editing.theirs.version, key: newKey(), theirs: undefined });
  }

  function cancelRename() {
    if (editing?.gone) drop(editing.id);
    setEditing(undefined);
  }

  function cancelOnEscape(e: KeyboardEvent) {
    if (e.key === "Escape") cancelRename();
  }

  // ---- Done, priority, project, delete ----

  type Change = Partial<Pick<Todo, "done" | "priority" | "projectId">>;

  async function change(t: Todo, fields: Change, key = newKey()) {
    setRowProblem(t.id);
    setNotice(undefined);
    setBusyFor(t.id, true);
    try {
      replace(await client.todo.update(t.id, { version: t.version, key, ...fields }));
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") onSignedOut();
      else if (o.kind === "conflict") {
        replace(o.current);
        setRowProblem(t.id, { message: CONFLICT });
      } else if (o.kind === "gone") {
        drop(t.id);
        setNotice("That todo no longer exists.");
      } else setRowProblem(t.id, problemFor(o, () => change(t, fields, key)));
    } finally {
      setBusyFor(t.id, false);
    }
  }

  async function remove(t: Todo) {
    setRowProblem(t.id);
    setNotice(undefined);
    setBusyFor(t.id, true);
    try {
      await client.todo.remove(t.id);
      drop(t.id);
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") onSignedOut();
      // Already gone: that's what I wanted.
      else if (o.kind === "gone") drop(t.id);
      else if (o.kind === "conflict") setRowProblem(t.id, { message: CONFLICT });
      else setRowProblem(t.id, problemFor(o, () => remove(t)));
    } finally {
      setBusyFor(t.id, false);
    }
  }

  function fixTitle(issue: todo.TitleProblem) {
    const t = todos.find((x) => x.id === issue.id);
    if (!t) return;
    setView("all");
    setFilter("all");
    startRename(t);
  }

  // ---- Showing ----

  const inView = todos.filter((t) =>
    view === "all" ? true : view === "none" ? t.projectId === null : t.projectId === view,
  );
  const counts: Record<Filter, number> = {
    all: inView.length,
    open: inView.filter((t) => !t.done).length,
    done: inView.filter((t) => t.done).length,
  };
  // The todo being renamed stays in view, even if it no longer matches.
  const shown = inView.filter(
    (t) => filter === "all" || (filter === "done") === t.done || editing?.id === t.id,
  );

  return (
    <main className="mx-auto max-w-2xl px-4 py-12">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="flex-1 text-3xl font-semibold tracking-tight text-gray-900">Todos</h1>
        <p className="text-sm text-gray-600">Signed in as {user.email}</p>
        <button type="button" className={secondary} onClick={signOut}>
          Sign out
        </button>
      </header>

      {load === "loaded" && (
        <Projects
          projects={projects}
          setProjects={setProjects}
          view={view}
          setView={setView}
          onSignedOut={onSignedOut}
        />
      )}

      <form onSubmit={add} className="mt-6 flex flex-wrap gap-2">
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
        <button type="submit" className={primary} disabled={!newTitle.trim() || addPending}>
          Add
        </button>
      </form>
      <ProblemMessage problem={addProblem} className="mt-2" />
      {notice && (
        <p role="status" className="mt-2 text-sm text-gray-700">
          {notice}
        </p>
      )}

      {titleIssues.length > 0 && (
        <section aria-labelledby="titles-to-fix" className="mt-6 rounded-md bg-amber-50 p-3">
          <h2 id="titles-to-fix" className="text-sm font-semibold text-amber-900">
            Titles to fix
          </h2>
          <p className="text-sm text-amber-900">These were saved before the title rules; rename them to fix them.</p>
          <ul aria-label="Titles to fix" className="mt-2 space-y-1">
            {titleIssues.map((issue) => (
              <li key={issue.id} className="flex items-center gap-2 text-sm text-amber-900">
                <span className="min-w-0 flex-1 truncate">
                  “{issue.title.replace(/\s+/g, " ")}” {RULE_TEXT[issue.rule]}
                </span>
                <button type="button" className={secondary} onClick={() => fixTitle(issue)}>
                  Fix title
                </button>
              </li>
            ))}
          </ul>
        </section>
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
      {load === "loaded" && shown.length === 0 && <p className="mt-6 text-gray-500">{EMPTY_MESSAGE[filter]}</p>}

      {load === "loaded" && shown.length > 0 && (
        <ul aria-label="Todos" className="mt-4 divide-y divide-gray-200">
          {shown.map((t) => (
            <li key={t.id} className="py-3">
              {editing?.id === t.id ? (
                <form onSubmit={rename} className="flex flex-col gap-2">
                  <div className="flex flex-wrap gap-2">
                    <input
                      aria-label="Todo title"
                      className={input}
                      value={editing.title}
                      autoFocus
                      onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                      onKeyDown={cancelOnEscape}
                    />
                    <button
                      type="submit"
                      className={primary}
                      disabled={!editing.title.trim() || renamePending || editing.gone || !!editing.theirs}
                    >
                      Save
                    </button>
                    <button type="button" className={secondary} onClick={cancelRename}>
                      Cancel
                    </button>
                  </div>
                  {editing.theirs && (
                    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700">
                      <span>
                        Someone else changed this todo while you were editing. Their title: “{editing.theirs.title}”
                      </span>
                      <button type="button" className={secondary} onClick={saveMineAnyway}>
                        Save mine anyway
                      </button>
                    </div>
                  )}
                  {editing.gone && (
                    <p role="alert" className="text-sm text-red-700">
                      This todo no longer exists. Your text is kept above; it won't be added again.
                    </p>
                  )}
                  <ProblemMessage problem={editing.problem} />
                </form>
              ) : (
                <TodoItem
                  t={t}
                  projects={projects}
                  busy={busy.has(t.id)}
                  onToggle={() => change(t, { done: !t.done })}
                  onPriority={(priority) => change(t, { priority })}
                  onProject={(projectId) => change(t, { projectId })}
                  onRename={() => startRename(t)}
                  onDelete={() => remove(t)}
                />
              )}
              <ProblemMessage problem={rowProblems[t.id]} className="mt-1" />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

interface ItemProps {
  t: Todo;
  projects: todo.Project[];
  busy: boolean;
  onToggle: () => void;
  onPriority: (p: Priority) => void;
  onProject: (id: number | null) => void;
  onRename: () => void;
  onDelete: () => void;
}

function TodoItem({ t, projects, busy, onToggle, onPriority, onProject, onRename, onDelete }: ItemProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <input
        type="checkbox"
        aria-label="Done"
        className="h-4 w-4 accent-indigo-600"
        checked={t.done}
        disabled={busy}
        onChange={onToggle}
      />
      <div className="min-w-0 flex-1">
        <span
          data-part="title"
          className={`block break-words ${t.done ? "text-gray-400 line-through" : "text-gray-900"}`}
          onDoubleClick={onRename}
        >
          {t.title}
        </span>
        {t.createdBy && <p className="text-xs text-gray-500">Created by {t.createdBy}</p>}
        {t.updatedBy && <p className="text-xs text-gray-500">Last changed by {t.updatedBy}</p>}
      </div>
      <select
        aria-label="Priority"
        className={select}
        value={t.priority}
        disabled={busy}
        onChange={(e) => onPriority(e.target.value as Priority)}
      >
        {PRIORITIES.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      <select
        aria-label="Project"
        className={select}
        value={t.projectId ?? ""}
        disabled={busy}
        onChange={(e) => onProject(e.target.value === "" ? null : Number(e.target.value))}
      >
        <option value="">No project</option>
        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </select>
      <button type="button" className={secondary} onClick={onRename}>
        Rename
      </button>
      <button type="button" className={secondary} disabled={busy} onClick={onDelete}>
        Delete
      </button>
    </div>
  );
}
