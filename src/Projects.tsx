import { FormEvent, useRef, useState } from "react";
import { client } from "./api.ts";
import type { todo } from "./lib/client.ts";
import { newKey, outcomeOf, type Problem } from "./saves.ts";
import { input, primary, secondary } from "./styles.ts";
import { ProblemMessage } from "./Problem.tsx";

// Which todos to show: every one, those without a project, or one project's.
export type View = "all" | "none" | number;

interface Props {
  projects: todo.Project[];
  setProjects: (update: (ps: todo.Project[]) => todo.Project[]) => void;
  view: View;
  setView: (v: View) => void;
  onSignedOut: () => void;
}

export default function Projects({ projects, setProjects, view, setView, onSignedOut }: Props) {
  const [newTitle, setNewTitle] = useState("");
  const [problem, setProblem] = useState<Problem>();
  const [renaming, setRenaming] = useState<string>();
  const creating = useRef(false);
  const [pending, setPending] = useState(false);
  const selected = typeof view === "number" ? projects.find((p) => p.id === view) : undefined;

  // Runs one save at a time; a failure keeps the typed text and may offer Retry.
  async function save(run: () => Promise<void>, retry: () => void) {
    if (creating.current) return;
    creating.current = true;
    setPending(true);
    setProblem(undefined);
    try {
      await run();
    } catch (err) {
      const o = outcomeOf(err);
      if (o.kind === "signed-out") onSignedOut();
      else if (o.kind === "gone") {
        setProjects((ps) => ps.filter((p) => p.id !== view));
        setView("all");
        setProblem({ message: "That project no longer exists." });
      } else if (o.kind === "conflict") setProblem({ message: "Not saved." });
      else setProblem({ message: o.message, retry: o.kind === "failed" ? retry : undefined });
    } finally {
      creating.current = false;
      setPending(false);
    }
  }

  function create(e: FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const key = newKey();
    const attempt = () =>
      save(async () => {
        const made = await client.todo.createProject({ title, key });
        setProjects((ps) => (ps.some((p) => p.id === made.id) ? ps : [...ps, made]));
        setNewTitle((typed) => (typed.trim() === title ? "" : typed));
      }, attempt);
    attempt();
  }

  function rename(e: FormEvent) {
    e.preventDefault();
    if (!selected || renaming === undefined || !renaming.trim()) return;
    const { id } = selected;
    const title = renaming;
    const attempt = () =>
      save(async () => {
        const saved = await client.todo.renameProject(id, { title });
        setProjects((ps) => ps.map((p) => (p.id === saved.id ? saved : p)));
        setRenaming(undefined);
      }, attempt);
    attempt();
  }

  function remove() {
    if (!selected) return;
    const { id } = selected;
    const attempt = () =>
      save(async () => {
        await client.todo.deleteProject(id);
        setProjects((ps) => ps.filter((p) => p.id !== id));
        setView("all");
      }, attempt);
    attempt();
  }

  const choose = (v: View) => {
    setView(v);
    setRenaming(undefined);
    setProblem(undefined);
  };

  const viewButton = (v: View, label: string) => (
    <button
      key={String(v)}
      type="button"
      aria-pressed={view === v}
      onClick={() => choose(v)}
      className={view === v ? primary : secondary}
    >
      {label}
    </button>
  );

  return (
    <section aria-labelledby="projects-heading" className="mt-6">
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
          <button type="button" className={secondary} onClick={() => setRenaming(selected.title)}>
            Rename project
          </button>
          <button type="button" className={secondary} disabled={pending} onClick={remove}>
            Delete project
          </button>
        </div>
      )}
      {selected && renaming !== undefined && (
        <form onSubmit={rename} className="mt-2 flex flex-wrap gap-2">
          <input
            aria-label="Project title"
            className={input}
            value={renaming}
            autoFocus
            onChange={(e) => setRenaming(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setRenaming(undefined)}
          />
          <button type="submit" className={primary} disabled={!renaming.trim() || pending}>
            Save project
          </button>
          <button type="button" className={secondary} onClick={() => setRenaming(undefined)}>
            Cancel
          </button>
        </form>
      )}

      <form onSubmit={create} className="mt-2 flex flex-wrap gap-2">
        <input
          aria-label="New project title"
          className={input}
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          placeholder="New project"
        />
        <button type="submit" className={secondary} disabled={!newTitle.trim() || pending}>
          Create project
        </button>
      </form>
      <ProblemMessage problem={problem} className="mt-2" />
    </section>
  );
}
