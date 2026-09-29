import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { client } from "./api.ts";
import type { todo } from "./lib/client.ts";
import { ErrorAt, SaveStatus } from "./Problem.tsx";
import Projects, { type View } from "./Projects.tsx";
import { describedBy, errorAt, newKey, outcomeOf, type Feedback } from "./saves.ts";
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

// Where focus goes after an action (see design.md, "Keyboard and focus").
const NEW_TODO = "#new-todo-title";
const RENAME_FIELD = "#rename-title";
const CURRENT_FILTER = '[aria-label="Filter"] [aria-pressed="true"]';
const control = (id: number, action: "done" | "rename" | "delete" | "save-anyway") =>
  `[data-todo="${id}"] [data-action="${action}"]`;

interface Editing {
  id: number;
  title: string;
  // The version I opened; a save against an older one is refused.
  version: number;
  // Saves whose reply never came: any may have been stored. Saving one of
  // their titles again reuses its key (a retry); a new title gets a new key.
  unsure?: Attempt[];
  // Their version, when someone else saved first.
  theirs?: Todo;
  gone?: boolean;
}

interface Attempt {
  title: string;
  key: string;
  version: number;
}

interface Props {
  user: todo.User;
  onSignedOut: () => void;
  // The sign-in form just went away: without this, focus is left on nothing.
  justSignedIn?: boolean;
}

export default function TodoList({ user, onSignedOut, justSignedIn }: Props) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [projects, setProjects] = useState<todo.Project[]>([]);
  const [titleIssues, setTitleIssues] = useState<todo.TitleProblem[]>([]);
  const [load, setLoad] = useState<Load>("loading");
  const [filter, setFilter] = useState<Filter>("all");
  const [view, setView] = useState<View>("all");
  const [newTitle, setNewTitle] = useState("");
  const [newPriority, setNewPriority] = useState<Priority>("normal");
  const [editing, setEditing] = useState<Editing>();
  const [feedback, setFeedback] = useState<Feedback>();
  // One save per submit: refs, so a second Enter in the same tick sees them.
  const adding = useRef(false);
  const [addPending, setAddPending] = useState(false);
  const renaming = useRef(false);
  const [renamePending, setRenamePending] = useState(false);
  // Todos with a save on its way: further changes to them are ignored
  // (not disabled: a control that becomes disabled loses keyboard focus).
  const busy = useRef(new Set<number>());

  // Focus goes to `selector` once React has rendered.
  const [focusRequest, setFocusRequest] = useState<{ selector: string }>();
  const focusNext = useCallback((selector: string) => setFocusRequest({ selector }), []);
  useEffect(() => {
    if (focusRequest) document.querySelector<HTMLElement>(focusRequest.selector)?.focus();
  }, [focusRequest]);

  useEffect(() => {
    if (justSignedIn) document.querySelector<HTMLElement>(NEW_TODO)?.focus();
  }, [justSignedIn]);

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

  async function signOut() {
    await client.todo.signout().catch(() => undefined);
    onSignedOut();
  }

  // ---- Showing ----

  const inProject = (t: Todo) => (view === "all" ? true : view === "none" ? t.projectId === null : t.projectId === view);
  const matches = (t: Todo) => filter === "all" || (filter === "done") === t.done;
  const inView = todos.filter(inProject);
  const counts: Record<Filter, number> = {
    all: inView.length,
    open: inView.filter((t) => !t.done).length,
    done: inView.filter((t) => t.done).length,
  };
  // The todo being renamed stays in view, even if it no longer matches.
  const shown = inView.filter((t) => matches(t) || editing?.id === t.id);

  // When a todo leaves the view, focus its neighbour's same control.
  function focusNeighbour(id: number, action: "done" | "delete", fallback: string) {
    const i = shown.findIndex((t) => t.id === id);
    const next = i < 0 ? undefined : (shown[i + 1] ?? shown[i - 1]);
    focusNext(next ? control(next.id, action) : fallback);
  }

  // ---- Adding ----

  interface AddAttempt {
    key: string;
    title: string;
    priority: Priority;
    projectId: number | null;
  }

  // An add whose reply never came: it may have been saved. Adding the same
  // thing again reuses its key, so it can't make a second todo.
  const unsureAdd = useRef<AddAttempt>();

  function add(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || adding.current) return;
    const attempt = { title, priority: newPriority, projectId: typeof view === "number" ? view : null };
    const u = unsureAdd.current;
    const same = u && u.title === title && u.priority === attempt.priority && u.projectId === attempt.projectId;
    runAdd({ ...attempt, key: same ? u.key : newKey() });
  }

  async function runAdd(attempt: AddAttempt) {
    if (adding.current) return;
    adding.current = true;
    setAddPending(true);
    setFeedback({ kind: "saving" });
    try {
      const created = await client.todo.create(attempt);
      unsureAdd.current = undefined;
      setTodos((ts) => (ts.some((t) => t.id === created.id) ? ts : [created, ...ts]));
      // Keep anything typed while the add was on its way.
      setNewTitle((typed) => (typed.trim() === attempt.title ? "" : typed));
      setNewPriority("normal");
      setFeedback({ kind: "saved" });
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") return onSignedOut();
      unsureAdd.current = o.kind === "failed" ? attempt : undefined;
      setFeedback(
        o.kind === "conflict" || o.kind === "gone"
          ? { kind: "error", where: "new-todo", message: "Your todo wasn't saved." }
          : errorAt("new-todo", o, () => runAdd(attempt)),
      );
    } finally {
      adding.current = false;
      setAddPending(false);
      focusNext(NEW_TODO);
    }
  }

  // ---- Renaming ----

  function startRename(t: Todo) {
    setEditing({ id: t.id, title: t.title, version: t.version });
    setFeedback(undefined);
  }

  // Save, Enter and Retry all save what the field holds now.
  const editingNow = useRef(editing);
  editingNow.current = editing;
  function saveRename() {
    const ed = editingNow.current;
    if (!ed || ed.gone || ed.theirs) return;
    const title = ed.title.trim();
    const again = ed.unsure?.findLast((a) => a.title === title);
    runRename(ed, title, again?.key ?? newKey(), again?.version ?? ed.version);
  }

  function rename(e: FormEvent) {
    e.preventDefault();
    saveRename();
  }

  async function runRename(ed: Editing, title: string, key: string, version = ed.version) {
    if (!title || renaming.current) return;
    renaming.current = true;
    setRenamePending(true);
    setFeedback({ kind: "saving" });
    try {
      for (;;) {
        try {
          const saved = await client.todo.update(ed.id, { version, title, key });
          replace(saved);
          // "Saved." only for what the server stored.
          if (saved.title !== title) {
            setEditing((cur) => cur && { ...cur, version: saved.version, unsure: undefined, theirs: saved });
            setFeedback(undefined);
            focusNext(control(ed.id, "save-anyway"));
            return;
          }
          setEditing(undefined);
          setFeedback({ kind: "saved" });
          focusNext(control(ed.id, "rename"));
          return;
        } catch (err) {
          const o = outcomeOf(err);
          if (o.kind === "signed-out") return onSignedOut();
          // My own earlier save whose reply was lost is what changed it:
          // not a competing edit. Save the new title on top of it.
          const mineLanded =
            o.kind === "conflict" &&
            o.current.updatedBy === user.email &&
            ed.unsure?.some((a) => a.title === o.current.title && a.version + 1 === o.current.version);
          if (o.kind === "conflict" && mineLanded) {
            replace(o.current);
            ed = { ...ed, unsure: undefined };
            version = o.current.version;
            key = newKey();
            setEditing((cur) => cur && { ...cur, version, unsure: undefined });
            continue;
          }
          if (o.kind === "conflict") {
            replace(o.current);
            setEditing((cur) => cur && { ...cur, theirs: o.current });
            setFeedback(undefined);
            focusNext(control(ed.id, "save-anyway"));
          } else if (o.kind === "gone") {
            setEditing((cur) => cur && { ...cur, gone: true, theirs: undefined });
            setFeedback(undefined);
            focusNext(RENAME_FIELD);
          } else {
            const attempt = { title, key, version };
            if (o.kind === "failed") setEditing((cur) => cur && { ...cur, unsure: [...(cur.unsure ?? []), attempt] });
            setFeedback(errorAt(`rename-${ed.id}`, o, saveRename));
            focusNext(RENAME_FIELD);
          }
          return;
        }
      }
    } finally {
      renaming.current = false;
      setRenamePending(false);
    }
  }

  // Deliberately save over their change: against their version, as a new save.
  function saveMineAnyway() {
    if (!editing?.theirs) return;
    const mine = { ...editing, version: editing.theirs.version, unsure: undefined, theirs: undefined };
    setEditing(mine);
    runRename(mine, mine.title.trim(), newKey());
  }

  function cancelRename() {
    if (!editing) return;
    if (editing.gone) {
      focusNeighbour(editing.id, "delete", NEW_TODO);
      drop(editing.id);
    } else {
      focusNext(control(editing.id, "rename"));
    }
    setEditing(undefined);
    setFeedback(undefined);
  }

  function cancelOnEscape(e: KeyboardEvent) {
    if (e.key === "Escape") cancelRename();
  }

  // ---- Done, priority, project, delete ----

  type Change = Partial<Pick<Todo, "done" | "priority" | "projectId">>;

  async function change(t: Todo, fields: Change, key = newKey()) {
    if (busy.current.has(t.id)) return;
    busy.current.add(t.id);
    setFeedback({ kind: "saving" });
    try {
      const saved = await client.todo.update(t.id, { version: t.version, key, ...fields });
      // Leaving the view: focus moves to the neighbour before it goes.
      if (!matches(saved) || !inProject(saved)) focusNeighbour(t.id, "done", CURRENT_FILTER);
      replace(saved);
      setFeedback({ kind: "saved" });
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") return onSignedOut();
      if (o.kind === "conflict") {
        replace(o.current);
        setFeedback({ kind: "error", where: `todo-${t.id}`, message: CONFLICT });
      } else if (o.kind === "gone") {
        focusNeighbour(t.id, "done", NEW_TODO);
        drop(t.id);
        setFeedback({ kind: "error", where: "list", message: "That todo no longer exists." });
      } else {
        setFeedback(errorAt(`todo-${t.id}`, o, () => change(t, fields, key)));
      }
    } finally {
      busy.current.delete(t.id);
    }
  }

  async function remove(t: Todo) {
    if (busy.current.has(t.id)) return;
    busy.current.add(t.id);
    setFeedback({ kind: "saving" });
    try {
      await client.todo.remove(t.id).catch((err) => {
        // Already gone: that's what I wanted.
        if (outcomeOf(err).kind !== "gone") throw err;
      });
      focusNeighbour(t.id, "delete", NEW_TODO);
      drop(t.id);
      setFeedback({ kind: "saved" });
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") return onSignedOut();
      if (o.kind === "conflict" || o.kind === "gone") {
        setFeedback({ kind: "error", where: `todo-${t.id}`, message: CONFLICT });
      } else {
        setFeedback(errorAt(`todo-${t.id}`, o, () => remove(t)));
      }
    } finally {
      busy.current.delete(t.id);
    }
  }

  function fixTitle(issue: todo.TitleProblem) {
    const t = todos.find((x) => x.id === issue.id);
    if (!t) return;
    setView("all");
    setFilter("all");
    startRename(t);
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="flex-1 text-3xl font-semibold tracking-tight text-gray-900">Todos</h1>
        <p className="min-w-0 break-all text-sm text-gray-600">Signed in as {user.email}</p>
        <button type="button" className={secondary} onClick={signOut}>
          Sign out
        </button>
      </header>
      <SaveStatus feedback={feedback} />

      {load === "loaded" && (
        <Projects
          projects={projects}
          setProjects={setProjects}
          view={view}
          setView={setView}
          feedback={feedback}
          setFeedback={setFeedback}
          focusNext={focusNext}
          onSignedOut={onSignedOut}
        />
      )}

      <form onSubmit={add} className="mt-6 flex flex-wrap gap-2">
        <input
          id="new-todo-title"
          aria-label="New todo title"
          className={input}
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="What needs doing?"
          {...describedBy(feedback, "new-todo")}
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
      <ErrorAt feedback={feedback} where="new-todo" className="mt-2" />
      <ErrorAt feedback={feedback} where="list" className="mt-2" />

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

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Filter">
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
      {load === "loaded" && shown.length === 0 && <p className="mt-6 text-gray-600">{EMPTY_MESSAGE[filter]}</p>}

      {load === "loaded" && shown.length > 0 && (
        <ul aria-label="Todos" className="mt-4 divide-y divide-gray-200">
          {shown.map((t) => (
            <li key={t.id} data-todo={t.id} className="py-3">
              {editing?.id === t.id ? (
                <form onSubmit={rename} className="flex flex-col gap-2">
                  <div className="flex flex-wrap gap-2">
                    <input
                      id="rename-title"
                      aria-label="Todo title"
                      className={input}
                      value={editing.title}
                      autoFocus
                      onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                      onKeyDown={cancelOnEscape}
                      {...describedBy(feedback, `rename-${t.id}`)}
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
                      <button type="button" data-action="save-anyway" className={secondary} onClick={saveMineAnyway}>
                        Save mine anyway
                      </button>
                    </div>
                  )}
                  {editing.gone && (
                    <p role="alert" className="text-sm text-red-700">
                      This todo no longer exists. Your text is kept above; it won't be added again.
                    </p>
                  )}
                  <ErrorAt feedback={feedback} where={`rename-${t.id}`} />
                </form>
              ) : (
                <TodoItem
                  t={t}
                  projects={projects}
                  onToggle={() => change(t, { done: !t.done })}
                  onPriority={(priority) => change(t, { priority })}
                  onProject={(projectId) => change(t, { projectId })}
                  onRename={() => startRename(t)}
                  onDelete={() => remove(t)}
                />
              )}
              <ErrorAt feedback={feedback} where={`todo-${t.id}`} className="mt-1" />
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
  onToggle: () => void;
  onPriority: (p: Priority) => void;
  onProject: (id: number | null) => void;
  onRename: () => void;
  onDelete: () => void;
}

// One todo. Its controls are described by its title, so a screen reader
// says which todo "Done" or "Delete" is about.
function TodoItem({ t, projects, onToggle, onPriority, onProject, onRename, onDelete }: ItemProps) {
  const titleId = `todo-title-${t.id}`;
  return (
    <div className="flex items-start gap-3">
      <input
        type="checkbox"
        aria-label="Done"
        aria-describedby={titleId}
        data-action="done"
        className="mt-0.5 h-5 w-5 shrink-0 accent-indigo-600"
        checked={t.done}
        onChange={onToggle}
      />
      <div className="min-w-0 flex-1">
        <span
          id={titleId}
          data-part="title"
          className={`block [overflow-wrap:anywhere] ${t.done ? "text-gray-500 line-through" : "text-gray-900"}`}
          onDoubleClick={onRename}
        >
          {t.title}
        </span>
        {t.createdBy && <p className="break-all text-xs text-gray-600">Created by {t.createdBy}</p>}
        {t.updatedBy && <p className="break-all text-xs text-gray-600">Last changed by {t.updatedBy}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          <select
            aria-label="Priority"
            aria-describedby={titleId}
            className={select}
            value={t.priority}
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
            aria-describedby={titleId}
            className={`${select} max-w-40`}
            value={t.projectId ?? ""}
            onChange={(e) => onProject(e.target.value === "" ? null : Number(e.target.value))}
          >
            <option value="">No project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <button type="button" data-action="rename" aria-describedby={titleId} className={secondary} onClick={onRename}>
            Rename
          </button>
          <button type="button" data-action="delete" aria-describedby={titleId} className={secondary} onClick={onDelete}>
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}
