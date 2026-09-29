import { FormEvent, useRef, useState } from "react";
import { client } from "./api.ts";
import type { todo } from "./lib/client.ts";
import { ErrorAt } from "./Problem.tsx";
import { describedBy, errorAt, newKey, outcomeOf, type Feedback, type SetFeedback, type Where } from "./saves.ts";
import { input, primary, secondary } from "./styles.ts";

// Which todos to show: every one, those without a project, or one project's.
export type View = "all" | "none" | number;

interface Props {
  projects: todo.Project[];
  setProjects: (update: (ps: todo.Project[]) => todo.Project[]) => void;
  view: View;
  setView: (v: View) => void;
  feedback?: Feedback;
  setFeedback: SetFeedback;
  focusNext: (selector: string) => void;
  onSignedOut: () => void;
}

const NEW_PROJECT = "#new-project-title";
const PROJECT_TITLE = "#project-title";
const DELETE_PROJECT = '[data-action="delete-project"]';
const RENAME_PROJECT = '[data-action="rename-project"]';
const ALL_PROJECTS = '[aria-label="Project"] [data-view="all"]';

export default function Projects(props: Props) {
  const { projects, setProjects, view, setView, feedback, setFeedback, focusNext, onSignedOut } = props;
  const [newTitle, setNewTitle] = useState("");
  const [renaming, setRenaming] = useState<string>();
  const saving = useRef(false);
  const [pending, setPending] = useState(false);
  const selected = typeof view === "number" ? projects.find((p) => p.id === view) : undefined;

  // Runs one save at a time. A failure keeps the typed text, is shown at
  // `where`, offers Retry when that might work, and puts focus on `field`.
  // (Busy buttons aren't disabled: a disabled button drops keyboard focus.)
  async function save(where: Where, field: string, run: () => Promise<void>, retry: () => void, after: string) {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setFeedback({ kind: "saving" });
    try {
      await run();
      setFeedback({ kind: "saved" });
      focusNext(after);
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") return onSignedOut();
      if (o.kind === "gone") {
        setProjects((ps) => ps.filter((p) => p.id !== view));
        setView("all");
        setFeedback({ kind: "error", where: "project", message: "That project no longer exists." });
        focusNext(ALL_PROJECTS);
      } else {
        setFeedback(o.kind === "conflict" ? { kind: "error", where, message: "Not saved." } : errorAt(where, o, retry));
        focusNext(field);
      }
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  function create(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const key = newKey();
    const attempt = () =>
      save(
        "new-project",
        NEW_PROJECT,
        async () => {
          const made = await client.todo.createProject({ title, key });
          setProjects((ps) => (ps.some((p) => p.id === made.id) ? ps : [...ps, made]));
          setNewTitle((typed) => (typed.trim() === title ? "" : typed));
        },
        attempt,
        NEW_PROJECT,
      );
    attempt();
  }

  function rename(e: FormEvent) {
    e.preventDefault();
    if (!selected || renaming === undefined || !renaming.trim()) return;
    const { id } = selected;
    const title = renaming;
    const attempt = () =>
      save(
        "project",
        PROJECT_TITLE,
        async () => {
          const saved = await client.todo.renameProject(id, { title });
          setProjects((ps) => ps.map((p) => (p.id === saved.id ? saved : p)));
          setRenaming(undefined);
        },
        attempt,
        RENAME_PROJECT,
      );
    attempt();
  }

  function remove() {
    if (!selected) return;
    const { id } = selected;
    const attempt = () =>
      save(
        "project",
        DELETE_PROJECT,
        async () => {
          await client.todo.deleteProject(id);
          setProjects((ps) => ps.filter((p) => p.id !== id));
          setView("all");
        },
        attempt,
        ALL_PROJECTS,
      );
    attempt();
  }

  const cancelRename = () => {
    setRenaming(undefined);
    focusNext(RENAME_PROJECT);
  };

  const choose = (v: View) => {
    setView(v);
    setRenaming(undefined);
    setFeedback(undefined);
  };

  const viewButton = (v: View, label: string) => (
    <button
      key={String(v)}
      type="button"
      data-view={String(v)}
      aria-pressed={view === v}
      onClick={() => choose(v)}
      className={`${view === v ? primary : secondary} max-w-full [overflow-wrap:anywhere]`}
    >
      {label}
    </button>
  );

  return (
    <section aria-labelledby="projects-heading" className="mt-4">
      <h2 id="projects-heading" className="text-sm font-semibold text-gray-700">
        Projects
      </h2>
      <div role="group" aria-label="Project" className="mt-2 flex flex-wrap gap-2">
        {viewButton("all", "All projects")}
        {viewButton("none", "No project")}
        {projects.map((p) => viewButton(p.id, p.title))}
      </div>

      {selected && renaming === undefined && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            data-action="rename-project"
            className={secondary}
            onClick={() => setRenaming(selected.title)}
          >
            Rename project
          </button>
          <button type="button" data-action="delete-project" className={secondary} onClick={remove}>
            Delete project
          </button>
        </div>
      )}
      {selected && renaming !== undefined && (
        <form onSubmit={rename} className="mt-2 flex flex-wrap gap-2">
          <input
            id="project-title"
            aria-label="Project title"
            className={input}
            value={renaming}
            autoFocus
            onChange={(e) => setRenaming(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && cancelRename()}
            {...describedBy(feedback, "project")}
          />
          <button type="submit" className={primary} disabled={!renaming.trim()} aria-disabled={pending || undefined}>
            Save project
          </button>
          <button type="button" className={secondary} onClick={cancelRename}>
            Cancel
          </button>
        </form>
      )}
      <ErrorAt feedback={feedback} where="project" className="mt-2" />

      <form onSubmit={create} className="mt-2 flex flex-wrap gap-2">
        <input
          id="new-project-title"
          aria-label="New project title"
          className={input}
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="New project"
          {...describedBy(feedback, "new-project")}
        />
        <button type="submit" className={secondary} disabled={!newTitle.trim()} aria-disabled={pending || undefined}>
          Create project
        </button>
      </form>
      <ErrorAt feedback={feedback} where="new-project" className="mt-2" />
    </section>
  );
}
