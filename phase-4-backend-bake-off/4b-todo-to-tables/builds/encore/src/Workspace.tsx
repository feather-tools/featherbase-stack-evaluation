import { FolderIcon, UserIcon, XIcon, StarIcon, ChevronDownIcon } from "lucide-react";
import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import AccountMenu from "./components/AccountMenu.tsx";
import AppSidebar from "./components/AppSidebar.tsx";
import { ProjectHeader, ProjectsPage } from "./components/Projects.tsx";
import TaskRow from "./components/TaskRow.tsx";
import { PRIORITIES, type Priority } from "./tasks.ts";
import { APIError, client } from "./api.ts";
import type { todo } from "./lib/client.ts";
import { ErrorAt, SaveStatus } from "./Problem.tsx";
import { hrefOf, sameRoute, useRoute, type Route } from "./route.ts";
import { describedBy, errorAt, newKey, outcomeOf, type Feedback } from "./saves.ts";

type Todo = todo.Todo;
type Filter = "all" | "open" | "done";
type Load = "loading" | "failed" | "loaded";

const RULE_TEXT: Record<todo.TitleRule, string> = {
  "blank": "is blank",
  "too-long": "is longer than 200 characters",
  "line-break": "has a line break",
};

const CONFLICT = "Someone else changed this todo, so your change wasn't saved.";

// Where focus goes after an action (see design.md of changes 05 and 06).
const NEW_TODO = "#new-todo-title";
const RENAME_FIELD = "#rename-title";
const CURRENT_FILTER = '[aria-label="Filter"] [aria-pressed="true"]';
const NEW_PROJECT = '[data-action="new-project"]';
const MOVE_SELECTED = '[data-action="move-selected"]';
// The main control of whichever view is showing: the add box, or on the
// Projects page, New project.
const VIEW_START = [NEW_TODO, NEW_PROJECT];
const unstarTab = (projectId: number) => `[aria-label="Starred projects"] [data-unstar="${projectId}"]`;
const control = (id: number, action: "done" | "actions" | "priority" | "save-anyway") =>
  `[data-todo="${id}"] [data-action="${action}"]`;

interface Attempt {
  title: string;
  key: string;
  version: number;
}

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

interface AddAttempt {
  key: string;
  title: string;
  priority: Priority;
  projectId: number | null;
}

interface Props {
  user: todo.User;
  onSignedOut: () => void;
  // The sign-in form just went away: without this, focus is left on nothing.
  justSignedIn?: boolean;
}

// Change 01's empty messages, for whichever view is showing.
const EMPTY: Record<Filter, string> = { all: "No todos yet.", open: "No open todos.", done: "No done todos." };

export default function Workspace({ user, onSignedOut, justSignedIn }: Props) {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [projects, setProjects] = useState<todo.Project[]>([]);
  const [starred, setStarred] = useState<number[]>([]);
  const [titleIssues, setTitleIssues] = useState<todo.TitleProblem[]>([]);
  const [load, setLoad] = useState<Load>("loading");
  const [route, go] = useRoute();
  const [filter, setFilter] = useState<Filter>("all");
  const [newTitle, setNewTitle] = useState("");
  const [newPriority, setNewPriority] = useState<Priority>("normal");
  const [editing, setEditing] = useState<Editing>();
  const [feedback, setFeedback] = useState<Feedback>();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  // One save per submit: refs, so a second Enter in the same tick sees them.
  const adding = useRef(false);
  const [addPending, setAddPending] = useState(false);
  const renaming = useRef(false);
  const [renamePending, setRenamePending] = useState(false);
  // Todos with a save on its way: further changes to them are ignored
  // (not disabled: a control that becomes disabled loses keyboard focus).
  const busy = useRef(new Set<number>());
  // A menu choice that moves focus itself tells the menu not to return it.
  const menuMovesFocus = useRef(false);

  // Focus goes to the first of `selectors` that exists, once React has rendered.
  const [focusRequest, setFocusRequest] = useState<{ selectors: string[] }>();
  const focusNext = useCallback(
    (selector: string | string[]) => setFocusRequest({ selectors: typeof selector === "string" ? [selector] : selector }),
    [],
  );
  useEffect(() => {
    if (!focusRequest) return;
    for (const s of focusRequest.selectors) {
      const el = document.querySelector<HTMLElement>(s);
      if (el) return el.focus();
    }
  }, [focusRequest]);

  useEffect(() => {
    Promise.all([client.todo.list(), client.todo.listProjects(), client.todo.titleProblems(), client.todo.listStars()])
      .then(([{ todos }, { projects }, { problems }, { projectIds }]) => {
        setTodos(todos);
        setProjects(projects);
        setTitleIssues(problems);
        setStarred(projectIds);
        setLoad("loaded");
        // The sign-in form just went away: focus the view's main control
        // (the Projects page only has it once loaded).
        if (justSignedIn) focusNext(VIEW_START);
      })
      .catch((err) => (outcomeOf(err).kind === "signed-out" ? onSignedOut() : setLoad("failed")));
    // Loads once; justSignedIn only matters for that first load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSignedOut]);

  // A new view starts at All, with nothing selected and no rename open
  // (except the one "Fix title" asked for).
  const routeKey = hrefOf(route);
  const renameAfterRoute = useRef<Todo | undefined>(undefined);
  useEffect(() => {
    setFilter("all");
    setSelected(new Set());
    const t = renameAfterRoute.current;
    renameAfterRoute.current = undefined;
    setEditing(t && { id: t.id, title: t.title, version: t.version });
  }, [routeKey]);

  // A project that no longer exists: back to Projects.
  const project = route.kind === "project" ? projects.find((p) => p.id === route.id) : undefined;
  useEffect(() => {
    // A redirect: replace the entry, so Back doesn't come here again.
    if (load === "loaded" && route.kind === "project" && !project) go({ kind: "projects" }, { replace: true });
  }, [load, route, project, go]);

  const replace = useCallback((saved: Todo) => {
    setTodos((ts) => ts.map((t) => (t.id === saved.id ? saved : t)));
    setTitleIssues((issues) => issues.filter((i) => i.id !== saved.id || i.title === saved.title));
  }, []);
  const drop = (id: number) => {
    setTodos((ts) => ts.filter((t) => t.id !== id));
    setTitleIssues((issues) => issues.filter((i) => i.id !== id));
    setSelected((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : s));
  };

  async function signOut() {
    await client.todo.signout().catch(() => undefined);
    onSignedOut();
  }

  // ---- Showing ----

  const projectName = (id: number | null) => (id === null ? "My tasks" : (projects.find((p) => p.id === id)?.title ?? ""));
  const inRoute = (t: Todo, r: Route = route) =>
    r.kind === "all" ? true : r.kind === "mine" ? t.projectId === null : r.kind === "project" ? t.projectId === r.id : false;
  const matches = (t: Todo) => filter === "all" || (filter === "done") === t.done;
  const inView = todos.filter((t) => inRoute(t));
  const counts: Record<Filter, number> = {
    all: inView.length,
    open: inView.filter((t) => !t.done).length,
    done: inView.filter((t) => t.done).length,
  };
  // The todo being renamed stays in view, even if it no longer matches.
  const shown = inView.filter((t) => matches(t) || editing?.id === t.id);
  const selecting = selected.size > 0;
  const openIn = (projectId: number | null) => todos.filter((t) => t.projectId === projectId && !t.done).length;

  // When a todo leaves the view, focus its neighbour's same control.
  function focusNeighbour(id: number, action: "done" | "actions", fallback: string) {
    const i = shown.findIndex((t) => t.id === id);
    const next = i < 0 ? undefined : (shown[i + 1] ?? shown[i - 1]);
    focusNext(next ? control(next.id, action) : fallback);
  }

  // ---- Adding ----

  // An add whose reply never came may have been saved. It waits, visible,
  // as an "Unsaved todo" with its own title, priority and Retry; the add box
  // stays free for other todos, which are always new adds. Retry resends
  // the add's own key (so the server returns the todo if it was made, or
  // makes it now), then changes the todo to what the card holds if I
  // corrected it there. One intended add, one todo.
  interface Unsaved {
    id: number;
    attempt: AddAttempt;
    title: string;
    priority: Priority;
    // The todo, once the add is known to have been made.
    made?: Todo;
    // The version my correction is based on: the one my add created (1), or
    // theirs after "Save mine anyway".
    base: number;
    // Corrections whose reply never came; resending one reuses its key, so
    // one that landed is recognised as mine.
    corrections: { title: string; priority: Priority; key: string; version: number }[];
    // Someone else changed the todo after it was added.
    theirs?: Todo;
    // Someone deleted it after it was added: it isn't made again unless I
    // choose "Add it again".
    deleted?: boolean;
  }
  const [unsavedAdds, setUnsavedAdds] = useState<Unsaved[]>([]);
  const unsavedNow = useRef(unsavedAdds);
  unsavedNow.current = unsavedAdds;
  const unsavedCount = useRef(0);
  const retrying = useRef(new Set<number>());
  const unsavedField = (id: number) => `#unsaved-title-${id}`;
  const updateUnsaved = (id: number, change: Partial<Unsaved>) =>
    setUnsavedAdds((us) => us.map((u) => (u.id === id ? { ...u, ...change } : u)));
  // Puts a todo in the list where the server lists it (newest first).
  const showTodo = (t: Todo) =>
    setTodos((ts) =>
      ts.some((x) => x.id === t.id)
        ? ts.map((x) => (x.id === t.id ? t : x))
        : [...ts, t].sort((a, b) => b.id - a.id),
    );

  function add(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || adding.current) return;
    // A project view adds to that project; My tasks and All tasks add without one.
    runAdd({ key: newKey(), title, priority: newPriority, projectId: route.kind === "project" ? route.id : null });
  }

  async function runAdd(attempt: AddAttempt) {
    if (adding.current) return;
    adding.current = true;
    setAddPending(true);
    setFeedback({ kind: "saving" });
    let focusTo: string = NEW_TODO;
    try {
      showTodo(await client.todo.create(attempt));
      setFeedback({ kind: "saved" });
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") return onSignedOut();
      if (!(err instanceof APIError)) {
        // No reply at all, so it may have been saved: it moves out of the
        // box into its own card. (An answer like 503 says it wasn't.)
        const id = ++unsavedCount.current;
        setUnsavedAdds((us) => [
          ...us,
          { id, attempt, title: attempt.title, priority: attempt.priority, base: 1, corrections: [] },
        ]);
        setFeedback({ kind: "error", where: `unsaved-${id}`, message: "Not saved: couldn't reach the server." });
        focusTo = unsavedField(id);
      } else {
        // Refused for certain (a title rule, say): nothing was saved; the
        // text stays in the box to fix.
        setFeedback(
          o.kind === "conflict" || o.kind === "gone"
            ? { kind: "error", where: "new-todo", message: "Your todo wasn't saved." }
            : errorAt("new-todo", o, () => runAdd(attempt)),
        );
        return;
      }
    } finally {
      adding.current = false;
      setAddPending(false);
      focusNext(focusTo);
    }
    // Saved, or moved into its card: the box is free again, keeping anything
    // typed while the add was on its way.
    setNewTitle((typed) => (typed.trim() === attempt.title ? "" : typed));
    setNewPriority("normal");
  }

  // Saves an unsaved todo as its card holds it now. The add is resent with
  // its own key; a correction (a title or priority changed in the card) is
  // then saved against the version my add created, like a rename: someone
  // else's later change is a conflict, never silently overwritten, and a
  // todo I didn't correct is left as it is on the server.
  async function retryUnsaved(id: number, mineAnyway?: Todo) {
    const u = unsavedNow.current.find((x) => x.id === id);
    if (!u || retrying.current.has(id) || (u.theirs && !mineAnyway) || u.deleted) return;
    const title = u.title.trim();
    if (!title) return;
    retrying.current.add(id);
    setFeedback({ kind: "saving" });
    let base = mineAnyway ? mineAnyway.version : u.base;
    let corrections = mineAnyway ? [] : u.corrections;
    const finish = () => {
      setUnsavedAdds((us) => us.filter((x) => x.id !== id));
      setFeedback({ kind: "saved" });
      focusNext(NEW_TODO);
    };
    try {
      let todo = u.made;
      if (!todo) {
        todo = await client.todo.create(u.attempt);
        showTodo(todo);
        updateUnsaved(id, { made: todo });
      }
      const corrected = title !== u.attempt.title || u.priority !== u.attempt.priority;
      if (!corrected && !mineAnyway) return finish();
      const again = corrections.findLast((c) => c.title === title && c.priority === u.priority);
      let key = again?.key ?? newKey();
      let version = again?.version ?? base;
      for (;;) {
        try {
          const saved = await client.todo.update(todo.id, { version, key, title, priority: u.priority });
          showTodo(saved);
          return finish();
        } catch (err) {
          const o = outcomeOf(err);
          // My own earlier correction, whose reply was lost, is what changed
          // it: save this one on top of it.
          const mine =
            o.kind === "conflict" &&
            o.current.updatedBy === user.email &&
            corrections.some(
              (c) => c.title === o.current.title && c.priority === o.current.priority && c.version + 1 === o.current.version,
            );
          if (o.kind === "conflict" && mine) {
            showTodo(o.current);
            base = version = o.current.version;
            corrections = [];
            key = newKey();
            updateUnsaved(id, { base, corrections });
            continue;
          }
          if (o.kind === "failed") {
            corrections = [...corrections, { title, priority: u.priority, key, version }];
            updateUnsaved(id, { corrections, base });
          }
          throw err;
        }
      }
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") return onSignedOut();
      if (o.kind === "gone") {
        // Someone deleted it after it was added (the server remembers its
        // add key, so resending doesn't make it again). Keep my text; adding
        // it again is my choice.
        if (u.made) drop(u.made.id);
        updateUnsaved(id, { deleted: true, made: undefined, theirs: undefined });
        setFeedback(undefined);
        focusNext(`#unsaved-again-${id}`);
        return;
      }
      if (o.kind === "conflict") {
        // Someone else changed it after it was added: show theirs, keep mine.
        showTodo(o.current);
        updateUnsaved(id, { made: o.current, theirs: o.current });
        setFeedback(undefined);
        focusNext(`#unsaved-anyway-${id}`);
        return;
      }
      // Keep what I typed, say why, and leave Retry there.
      setFeedback({ kind: "error", where: `unsaved-${id}`, message: o.message });
      focusNext(unsavedField(id));
    } finally {
      retrying.current.delete(id);
    }
  }

  // Deliberately add a deleted todo again: a new add, with a new key.
  async function addUnsavedAgain(id: number) {
    const u = unsavedNow.current.find((x) => x.id === id);
    if (!u?.deleted || retrying.current.has(id)) return;
    const title = u.title.trim();
    if (!title) return;
    const attempt = { key: newKey(), title, priority: u.priority, projectId: u.attempt.projectId };
    updateUnsaved(id, { deleted: false, attempt, base: 1, corrections: [], made: undefined });
    unsavedNow.current = unsavedNow.current.map((x) =>
      x.id === id ? { ...x, deleted: false, attempt, base: 1, corrections: [], made: undefined } : x,
    );
    await retryUnsaved(id);
  }

  // Deliberately save my correction over their change.
  function saveUnsavedAnyway(id: number) {
    const u = unsavedNow.current.find((x) => x.id === id);
    if (!u?.theirs) return;
    const theirs = u.theirs;
    updateUnsaved(id, { theirs: undefined, base: theirs.version, corrections: [] });
    unsavedNow.current = unsavedNow.current.map((x) =>
      x.id === id ? { ...x, theirs: undefined, base: theirs.version, corrections: [] } : x,
    );
    void retryUnsaved(id, theirs);
  }

  // ---- Renaming ----

  function startRename(t: Todo) {
    menuMovesFocus.current = true;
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
          focusNext(control(ed.id, "actions"));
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
      focusNeighbour(editing.id, "actions", NEW_TODO);
      drop(editing.id);
    } else {
      focusNext(control(editing.id, "actions"));
    }
    setEditing(undefined);
    setFeedback(undefined);
  }

  function cancelOnEscape(e: KeyboardEvent) {
    if (e.key === "Escape") cancelRename();
  }

  // ---- Done, priority, moving, delete ----

  type Change = Partial<Pick<Todo, "done" | "priority" | "projectId">>;

  // Saves one change to one todo; true if it was saved.
  async function change(t: Todo, fields: Change, key = newKey(), focusAfterFailure?: string): Promise<boolean> {
    if (busy.current.has(t.id)) return false;
    busy.current.add(t.id);
    setFeedback({ kind: "saving" });
    try {
      const saved = await client.todo.update(t.id, { version: t.version, key, ...fields });
      // Leaving the view: focus moves to the neighbour before it goes.
      if (!matches(saved) || !inRoute(saved)) {
        focusNeighbour(t.id, fields.done === undefined ? "actions" : "done", fields.done === undefined ? NEW_TODO : CURRENT_FILTER);
      }
      replace(saved);
      setFeedback({ kind: "saved" });
      return true;
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") {
        onSignedOut();
        return false;
      }
      if (o.kind === "conflict") {
        replace(o.current);
        setFeedback({ kind: "error", where: `todo-${t.id}`, message: CONFLICT });
      } else if (o.kind === "gone") {
        focusNeighbour(t.id, "done", NEW_TODO);
        drop(t.id);
        setFeedback({ kind: "error", where: "list", message: "That todo no longer exists." });
        return false;
      } else {
        setFeedback(errorAt(`todo-${t.id}`, o, () => void change(t, fields, key)));
      }
      // A move chosen from a menu gave focus up; the todo is still here.
      if (focusAfterFailure) focusNext(focusAfterFailure);
      return false;
    } finally {
      busy.current.delete(t.id);
    }
  }

  // Moving changes only the project.
  function move(t: Todo, projectId: number | null) {
    if (t.projectId === projectId) return;
    if (!inRoute({ ...t, projectId })) menuMovesFocus.current = true;
    void change(t, { projectId }, newKey(), control(t.id, "actions"));
  }

  function dropTask(todoId: number, projectId: number | null) {
    const t = todos.find((x) => x.id === todoId);
    if (t) move(t, projectId);
  }

  // Moves every selected todo, one save each; stops at the first that fails
  // (its error shows next to it), keeping the rest selected.
  async function moveSelected(projectId: number | null) {
    const chosen = shown.filter((t) => selected.has(t.id));
    for (const t of chosen) {
      if (t.projectId !== projectId && !(await change(t, { projectId }, newKey(), MOVE_SELECTED))) return;
      setSelected((s) => new Set([...s].filter((x) => x !== t.id)));
    }
    focusNext(NEW_TODO);
  }

  async function remove(t: Todo) {
    if (busy.current.has(t.id)) return;
    busy.current.add(t.id);
    menuMovesFocus.current = true;
    setFeedback({ kind: "saving" });
    try {
      await client.todo.remove(t.id).catch((err) => {
        // Already gone: that's what I wanted.
        if (outcomeOf(err).kind !== "gone") throw err;
      });
      focusNeighbour(t.id, "actions", NEW_TODO);
      drop(t.id);
      setFeedback({ kind: "saved" });
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") return onSignedOut();
      focusNext(control(t.id, "actions"));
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
    if (route.kind === "all") {
      setFilter("all");
      startRename(t);
    } else {
      renameAfterRoute.current = t;
      go({ kind: "all" });
    }
  }

  // ---- Stars ----

  async function star(projectId: number, on: boolean) {
    setStarred((s) => (on ? (s.includes(projectId) ? s : [...s, projectId]) : s.filter((x) => x !== projectId)));
    try {
      const { projectIds } = await (on ? client.todo.star(projectId) : client.todo.unstar(projectId));
      setStarred(projectIds);
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") return onSignedOut();
      setStarred((s) => (on ? s.filter((x) => x !== projectId) : [...s, projectId]));
      setFeedback({ kind: "error", where: "list", message: on ? "Couldn't star that project." : "Couldn't unstar that project." });
    }
  }

  const tabs = starred.map((id) => projects.find((p) => p.id === id)).filter((p): p is todo.Project => !!p);

  // Closing a tab unstars it; focus moves to the next tab's close button,
  // else the previous one's, else the view's main control.
  function closeTab(projectId: number) {
    const i = tabs.findIndex((p) => p.id === projectId);
    const next = tabs[i + 1] ?? tabs[i - 1];
    focusNext(next ? [unstarTab(next.id), ...VIEW_START] : VIEW_START);
    void star(projectId, false);
  }

  // ---- Layout ----

  const viewTitle = route.kind === "all" ? "All tasks" : route.kind === "mine" ? "My tasks" : "";
  const viewSub =
    route.kind === "all"
      ? "Everything, across My tasks and every project"
      : "Tasks in no project, from everyone who shares this list";
  const shared = { setProjects, feedback, setFeedback, focusNext, onSignedOut, go };

  return (
    <SidebarProvider>
      <AppSidebar
        route={route}
        projects={projects}
        starred={starred}
        openMine={openIn(null)}
        openAll={todos.filter((t) => !t.done).length}
        openIn={openIn}
        go={go}
        onStar={star}
        onDropTask={dropTask}
      />
      <SidebarInset className="min-w-0">
        <header className="flex h-12 items-center gap-2 border-b px-3 sm:px-4">
          <SidebarTrigger aria-label="Open menu" className="md:hidden" />
          <div className="ml-auto">
            <AccountMenu email={user.email} onSignOut={signOut} />
          </div>
        </header>
        <div className="mx-auto w-full max-w-4xl px-3 pb-10 sm:px-6">
          {tabs.length > 0 && (
            <nav aria-label="Starred projects" className="flex flex-wrap gap-1 border-b pt-3">
              {tabs.map((p) => {
                const here: Route = { kind: "project", id: p.id };
                const current = sameRoute(route, here);
                return (
                  <span
                    key={p.id}
                    className={`-mb-px flex max-w-full items-center gap-1 rounded-t-lg border border-b-0 px-2 py-1.5 text-sm transition-colors ${
                      current ? "border-border bg-background font-medium" : "border-transparent text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <StarIcon aria-hidden className="size-3.5 shrink-0 text-star" fill="currentColor" />
                    <a
                      href={hrefOf(here)}
                      aria-current={current ? "page" : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        go(here);
                      }}
                      className="min-w-0 truncate rounded-sm"
                    >
                      {p.title}
                    </a>
                    <button
                      type="button"
                      aria-label={`Unstar ${p.title}`}
                      data-unstar={p.id}
                      onClick={() => closeTab(p.id)}
                      className="flex size-6 shrink-0 items-center justify-center rounded-sm hover:bg-muted"
                    >
                      <XIcon aria-hidden className="size-3.5" />
                    </button>
                  </span>
                );
              })}
            </nav>
          )}
          <div className="pt-4">
            <SaveStatus feedback={feedback} />
          </div>

          {load === "loading" && (
            <p role="status" className="mt-4 text-muted-foreground">
              Loading todos…
            </p>
          )}
          {load === "failed" && (
            <p role="alert" className="mt-4 text-destructive">
              Couldn't load todos.
            </p>
          )}

          {load === "loaded" && route.kind === "projects" && (
            <div className="mt-2">
              <ProjectsPage
                {...shared}
                projects={projects}
                starred={starred}
                onStar={star}
                counts={(id) => ({
                  open: todos.filter((t) => t.projectId === id && !t.done).length,
                  done: todos.filter((t) => t.projectId === id && t.done).length,
                })}
              />
            </div>
          )}

          {route.kind !== "projects" && (
            <section aria-labelledby="view-title" className="mt-2">
              {route.kind === "project" ? (
                project && (
                  <ProjectHeader
                    key={project.id}
                    {...shared}
                    project={project}
                    starred={starred.includes(project.id)}
                    onStar={(on) => void star(project.id, on)}
                  />
                )
              ) : (
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <h1 id="view-title" className="text-xl font-semibold tracking-tight">
                    {viewTitle}
                  </h1>
                  <span className="text-sm text-muted-foreground">{viewSub}</span>
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter">
                {(["all", "open", "done"] as const).map((f) => (
                  <Button
                    key={f}
                    type="button"
                    size="sm"
                    variant={filter === f ? "default" : "outline"}
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                    className="rounded-full px-3"
                  >
                    {f[0].toUpperCase() + f.slice(1)} {load === "loaded" && counts[f]}
                  </Button>
                ))}
              </div>

              <form onSubmit={add} className="mt-3 flex flex-wrap gap-2">
                <Input
                  id="new-todo-title"
                  aria-label="New todo title"
                  className="min-w-0 flex-1 basis-48"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Add a task"
                  {...describedBy(feedback, "new-todo")}
                />
                <select
                  aria-label="New todo priority"
                  className="h-8 rounded-lg border border-input bg-background px-2 text-sm dark:bg-input/30"
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as Priority)}
                >
                  {PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <Button type="submit" disabled={!newTitle.trim() || addPending}>
                  Add
                </Button>
              </form>
              <ErrorAt feedback={feedback} where="new-todo" className="mt-2" />
              {unsavedAdds.map((u) => (
                <div
                  key={u.id}
                  role="group"
                  aria-label="Unsaved todo"
                  className="mt-3 rounded-lg border border-l-4 border-destructive/50 border-l-destructive bg-card p-3 motion-safe:animate-in motion-safe:fade-in"
                >
                  <p className="text-sm">
                    This todo may not have been saved. <strong className="font-medium">Retry</strong> saves it once, as
                    it is here.
                  </p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void retryUnsaved(u.id);
                    }}
                    className="mt-2 flex flex-wrap gap-2"
                  >
                    <Input
                      id={`unsaved-title-${u.id}`}
                      aria-label="Unsaved todo title"
                      className="min-w-0 flex-1 basis-48 bg-background"
                      value={u.title}
                      onChange={(e) => updateUnsaved(u.id, { title: e.target.value })}
                      {...describedBy(feedback, `unsaved-${u.id}`)}
                    />
                    <select
                      aria-label="Unsaved todo priority"
                      className="h-8 rounded-lg border border-input bg-background px-2 text-sm dark:bg-input/30"
                      value={u.priority}
                      onChange={(e) => updateUnsaved(u.id, { priority: e.target.value as Priority })}
                    >
                      {PRIORITIES.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" variant="outline" disabled={!u.title.trim() || !!u.theirs || !!u.deleted}>
                      Retry
                    </Button>
                  </form>
                  {u.deleted && (
                    <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-destructive">
                      <span>
                        Someone deleted this todo after it was added. Your text is kept; it won't be added again unless
                        you choose to.
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        id={`unsaved-again-${u.id}`}
                        onClick={() => void addUnsavedAgain(u.id)}
                      >
                        Add it again
                      </Button>
                    </div>
                  )}
                  {u.theirs && (
                    <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-sm text-destructive">
                      <span>Someone else changed this todo after it was added. Their title: “{u.theirs.title}”</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        id={`unsaved-anyway-${u.id}`}
                        onClick={() => saveUnsavedAnyway(u.id)}
                      >
                        Save mine anyway
                      </Button>
                    </div>
                  )}
                  <ErrorAt feedback={feedback} where={`unsaved-${u.id}`} className="mt-2" />
                </div>
              ))}
              <ErrorAt feedback={feedback} where="list" className="mt-2" />

              {titleIssues.length > 0 && (
                <section
                  aria-labelledby="titles-to-fix"
                  className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
                >
                  <h2 id="titles-to-fix" className="text-sm font-semibold">
                    Titles to fix
                  </h2>
                  <p className="text-sm">These were saved before the title rules; rename them to fix them.</p>
                  <ul aria-label="Titles to fix" className="mt-2 space-y-1">
                    {titleIssues.map((issue) => (
                      <li key={issue.id} className="flex items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1 truncate">
                          “{issue.title.replace(/\s+/g, " ")}” {RULE_TEXT[issue.rule]}
                        </span>
                        <Button type="button" variant="outline" size="sm" onClick={() => fixTitle(issue)}>
                          Fix title
                        </Button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {selecting && (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-focus/40 bg-muted px-3 py-2 text-sm motion-safe:animate-in motion-safe:fade-in">
                  <span>{selected.size} selected</span>
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="sm" className="ml-auto" data-action="move-selected">
                        Move selected to <ChevronDownIcon aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52" onCloseAutoFocus={(e) => e.preventDefault()}>
                      {[{ id: null, title: "My tasks" }, ...projects].map((p) => (
                        <DropdownMenuItem key={p.id ?? "mine"} onSelect={() => void moveSelected(p.id)}>
                          {p.id === null ? <UserIcon aria-hidden /> : <FolderIcon aria-hidden />}
                          <span className="truncate">{p.title}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setSelected(new Set());
                      focusNext(NEW_TODO);
                    }}
                  >
                    Clear selection
                  </Button>
                </div>
              )}

              {load === "loaded" && shown.length === 0 && (
                <p className="mt-4 rounded-lg border border-dashed px-3 py-6 text-center text-muted-foreground">
                  {EMPTY[filter]}
                </p>
              )}

              {load === "loaded" && shown.length > 0 && (
                <ul aria-label="Todos" className="mt-3 divide-y overflow-hidden rounded-lg border bg-card">
                  {shown.map((t) => (
                    <li key={t.id} data-todo={t.id} className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200">
                      {editing?.id === t.id ? (
                        <form onSubmit={rename} className="flex flex-col gap-2 px-3 py-2.5">
                          <div className="flex flex-wrap gap-2">
                            <Input
                              id="rename-title"
                              aria-label="Todo title"
                              className="min-w-0 flex-1 basis-48"
                              value={editing.title}
                              autoFocus
                              onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                              onKeyDown={cancelOnEscape}
                              {...describedBy(feedback, `rename-${t.id}`)}
                            />
                            <Button
                              type="submit"
                              disabled={!editing.title.trim() || renamePending || editing.gone || !!editing.theirs}
                            >
                              Save
                            </Button>
                            <Button type="button" variant="ghost" onClick={cancelRename}>
                              Cancel
                            </Button>
                          </div>
                          {editing.theirs && (
                            <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                              <span>
                                Someone else changed this todo while you were editing. Their title: “{editing.theirs.title}”
                              </span>
                              <Button type="button" variant="outline" size="sm" data-action="save-anyway" onClick={saveMineAnyway}>
                                Save mine anyway
                              </Button>
                            </div>
                          )}
                          {editing.gone && (
                            <p role="alert" className="text-sm text-destructive">
                              This todo no longer exists. Your text is kept above; it won't be added again.
                            </p>
                          )}
                          <ErrorAt feedback={feedback} where={`rename-${t.id}`} />
                        </form>
                      ) : (
                        <TaskRow
                          t={t}
                          projects={projects}
                          where={route.kind === "all" ? projectName(t.projectId) : undefined}
                          selected={selected.has(t.id)}
                          selecting={selecting}
                          onSelect={(on) =>
                            setSelected((s) => {
                              const next = new Set(s);
                              if (on) next.add(t.id);
                              else next.delete(t.id);
                              return next;
                            })
                          }
                          onToggle={() => void change(t, { done: !t.done })}
                          onPriority={(priority) => void change(t, { priority })}
                          onMove={(projectId) => move(t, projectId)}
                          onRename={() => startRename(t)}
                          onDelete={() => void remove(t)}
                          menuMovesFocus={menuMovesFocus}
                        />
                      )}
                      <ErrorAt feedback={feedback} where={`todo-${t.id}`} className="px-3 pb-2" />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
