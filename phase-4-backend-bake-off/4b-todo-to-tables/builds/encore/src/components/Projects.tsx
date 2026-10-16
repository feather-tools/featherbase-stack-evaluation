import { ChevronRightIcon, FolderIcon, PlusIcon, StarIcon } from "lucide-react";
import { FormEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { client } from "../api.ts";
import type { todo } from "../lib/client.ts";
import { ErrorAt } from "../Problem.tsx";
import { hrefOf, type Go } from "../route.ts";
import { describedBy, errorAt, newKey, outcomeOf, type Feedback, type SetFeedback, type Where } from "../saves.ts";

const NEW_PROJECT_TITLE = "#new-project-title";
const NEW_PROJECT = '[data-action="new-project"]';
const PROJECT_TITLE = "#project-title";
const RENAME_PROJECT = '[data-action="rename-project"]';
const DELETE_PROJECT = '[data-action="delete-project"]';

// Busy, not disabled: a disabled button drops keyboard focus.
const BUSY = "aria-disabled:cursor-wait aria-disabled:opacity-50";

interface Shared {
  setProjects: (update: (ps: todo.Project[]) => todo.Project[]) => void;
  feedback?: Feedback;
  setFeedback: SetFeedback;
  focusNext: (selector: string) => void;
  onSignedOut: () => void;
  go: Go;
}

// Runs one project save at a time. A failure keeps the typed text, is shown
// at `where`, offers Retry when that might work, and puts focus on `field`.
function useSave({ setProjects, setFeedback, focusNext, onSignedOut, go }: Shared) {
  const saving = useRef(false);
  const [pending, setPending] = useState(false);
  async function save(where: Where, field: string, run: () => Promise<void>, retry: () => void, after: string, id?: number) {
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
        go({ kind: "projects" }, { replace: true });
        setFeedback({ kind: "error", where: "new-project", message: "That project no longer exists." });
        setProjects((ps) => ps.filter((p) => p.id !== id));
        focusNext(NEW_PROJECT);
      } else {
        setFeedback(o.kind === "conflict" ? { kind: "error", where, message: "Not saved." } : errorAt(where, o, retry));
        focusNext(field);
      }
    } finally {
      saving.current = false;
      setPending(false);
    }
  }
  return { save, pending };
}

export function StarButton({ p, starred, onStar }: { p: todo.Project; starred: boolean; onStar: (on: boolean) => void }) {
  return (
    <button
      type="button"
      aria-label={`${starred ? "Unstar" : "Star"} ${p.title}`}
      aria-pressed={starred}
      onClick={() => onStar(!starred)}
      className={`flex size-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-muted ${
        starred ? "text-star" : "text-muted-foreground"
      }`}
    >
      <StarIcon aria-hidden className="size-4" fill={starred ? "currentColor" : "none"} />
    </button>
  );
}

interface PageProps extends Shared {
  projects: todo.Project[];
  starred: number[];
  counts: (projectId: number) => { open: number; done: number };
  onStar: (projectId: number, on: boolean) => void;
}

// The Projects page: every project with its open and done counts, and New project.
export function ProjectsPage(props: PageProps) {
  const { projects, starred, counts, onStar, feedback, setProjects, go } = props;
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const { save, pending } = useSave(props);

  function create(e: FormEvent) {
    e.preventDefault();
    const clean = title.trim();
    if (!clean) return;
    const key = newKey();
    const attempt = () =>
      save(
        "new-project",
        NEW_PROJECT_TITLE,
        async () => {
          const made = await client.todo.createProject({ title: clean, key });
          setProjects((ps) => (ps.some((p) => p.id === made.id) ? ps : [...ps, made]));
          setTitle((typed) => (typed.trim() === clean ? "" : typed));
        },
        attempt,
        NEW_PROJECT_TITLE,
      );
    attempt();
  }

  return (
    <section aria-labelledby="view-title">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 id="view-title" className="text-xl font-semibold tracking-tight">
          Projects
        </h1>
        <Button type="button" data-action="new-project" onClick={() => setCreating(true)} aria-expanded={creating}>
          <PlusIcon aria-hidden /> New project
        </Button>
      </div>
      {creating && (
        <form
          onSubmit={create}
          className="mb-4 flex flex-wrap gap-2 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1"
        >
          <Input
            id="new-project-title"
            aria-label="New project title"
            placeholder="Project name"
            autoFocus
            className="min-w-0 flex-1 basis-48"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setCreating(false);
                props.focusNext(NEW_PROJECT);
              }
            }}
            {...describedBy(feedback, "new-project")}
          />
          <Button type="submit" disabled={!title.trim()} aria-disabled={pending || undefined} className={BUSY}>
            Create project
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setCreating(false);
              props.focusNext(NEW_PROJECT);
            }}
          >
            Cancel
          </Button>
        </form>
      )}
      <ErrorAt feedback={feedback} where="new-project" className="mb-3" />
      {projects.length === 0 ? (
        <p className="text-muted-foreground">No projects yet.</p>
      ) : (
        <ul aria-label="Projects" className="divide-y rounded-lg border bg-card">
          {projects.map((p) => {
            const c = counts(p.id);
            return (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2 transition-colors hover:bg-muted/50">
                <StarButton p={p} starred={starred.includes(p.id)} onStar={(on) => onStar(p.id, on)} />
                <a
                  href={hrefOf({ kind: "project", id: p.id })}
                  onClick={(e) => {
                    e.preventDefault();
                    go({ kind: "project", id: p.id });
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1"
                >
                  <FolderIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{p.title}</span>
                  <span data-part="counts" className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {c.open} open · {c.done} done
                  </span>
                  <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface HeaderProps extends Shared {
  project: todo.Project;
  starred: boolean;
  onStar: (on: boolean) => void;
}

// A project view's title, with star, Rename project and Delete project.
export function ProjectHeader(props: HeaderProps) {
  const { project, starred, onStar, feedback, setProjects, focusNext, go } = props;
  const [renaming, setRenaming] = useState<string>();
  const { save, pending } = useSave(props);

  function rename(e: FormEvent) {
    e.preventDefault();
    if (renaming === undefined || !renaming.trim()) return;
    const { id } = project;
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
        id,
      );
    attempt();
  }

  function remove() {
    const { id } = project;
    const attempt = () =>
      save(
        "project",
        DELETE_PROJECT,
        async () => {
          await client.todo.deleteProject(id);
          setProjects((ps) => ps.filter((p) => p.id !== id));
          // The deleted project's view is gone: replace it, so Back skips it.
          go({ kind: "projects" }, { replace: true });
        },
        attempt,
        NEW_PROJECT,
        id,
      );
    attempt();
  }

  const cancelRename = () => {
    setRenaming(undefined);
    focusNext(RENAME_PROJECT);
  };

  return (
    <>
      {renaming === undefined ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h1 id="view-title" className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            {project.title}
          </h1>
          <StarButton p={project} starred={starred} onStar={onStar} />
          <span className="text-sm text-muted-foreground">Project</span>
          <div className="ml-auto flex gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-action="rename-project"
              onClick={() => setRenaming(project.title)}
            >
              Rename project
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-action="delete-project"
              className={`text-destructive ${BUSY}`}
              aria-disabled={pending || undefined}
              onClick={remove}
            >
              Delete project
            </Button>
          </div>
        </div>
      ) : (
        <form onSubmit={rename} className="flex flex-wrap gap-2">
          <Input
            id="project-title"
            aria-label="Project title"
            className="min-w-0 flex-1 basis-48"
            value={renaming}
            autoFocus
            onChange={(e) => setRenaming(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && cancelRename()}
            {...describedBy(feedback, "project")}
          />
          <Button type="submit" disabled={!renaming.trim()} aria-disabled={pending || undefined} className={BUSY}>
            Save project
          </Button>
          <Button type="button" variant="ghost" onClick={cancelRename}>
            Cancel
          </Button>
        </form>
      )}
      <ErrorAt feedback={feedback} where="project" className="mt-2" />
    </>
  );
}
