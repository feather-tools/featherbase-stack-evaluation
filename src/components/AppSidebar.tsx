import { FolderIcon, FoldersIcon, ListChecksIcon, ListTodoIcon, StarIcon, UserIcon } from "lucide-react";
import { useState, type DragEvent, type ReactNode } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import type { todo } from "../lib/client.ts";
import { hrefOf, sameRoute, type Route } from "../route.ts";
import { DRAG_TYPE } from "../tasks.ts";

interface Props {
  route: Route;
  projects: todo.Project[];
  starred: number[];
  // Open tasks: with no project, in all, per project.
  openMine: number;
  openAll: number;
  openIn: (projectId: number) => number;
  go: (r: Route) => void;
  onStar: (projectId: number, on: boolean) => void;
  // A task dropped on My tasks (null) or a project.
  onDropTask: (todoId: number, projectId: number | null) => void;
}

// A place a task can be dragged to. Dropping is the mouse route; the task's
// actions menu ("Move to") and "Move selected to" are the keyboard routes.
function useDropTarget(projectId: number | null, onDropTask: Props["onDropTask"]) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (e: DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        setOver(false);
        const id = Number(e.dataTransfer.getData(DRAG_TYPE));
        if (!id) return;
        e.preventDefault();
        onDropTask(id, projectId);
      },
    },
  };
}

const DROP_RING = "ring-2 ring-focus bg-sidebar-accent";

function Count({ n, label }: { n: number; label: string }) {
  return (
    <SidebarMenuBadge data-part="count" aria-label={`${n} ${label}`}>
      {n}
    </SidebarMenuBadge>
  );
}

function ProjectItem(props: Props & { p: todo.Project; close: () => void }) {
  const { p, route, starred, go, onStar, onDropTask, openIn, close } = props;
  const drop = useDropTarget(p.id, onDropTask);
  const isStarred = starred.includes(p.id);
  const here: Route = { kind: "project", id: p.id };
  return (
    <SidebarMenuSubItem data-project={p.id} {...drop.handlers}>
      <SidebarMenuSubButton asChild isActive={sameRoute(route, here)} className={`pr-14 ${drop.over ? DROP_RING : ""}`}>
        <a
          href={hrefOf(here)}
          aria-current={sameRoute(route, here) ? "page" : undefined}
          onClick={(e) => {
            e.preventDefault();
            go(here);
            close();
          }}
        >
          <FolderIcon aria-hidden />
          <span className="truncate">{p.title}</span>
        </a>
      </SidebarMenuSubButton>
      <button
        type="button"
        aria-label={`${isStarred ? "Unstar" : "Star"} ${p.title}`}
        aria-pressed={isStarred}
        onClick={() => onStar(p.id, !isStarred)}
        className={`absolute top-1 right-7 flex size-5 items-center justify-center rounded-md hover:bg-sidebar-accent ${
          isStarred ? "text-star" : "text-muted-foreground opacity-60 hover:opacity-100 focus-visible:opacity-100"
        }`}
      >
        <StarIcon aria-hidden className="size-3.5" fill={isStarred ? "currentColor" : "none"} />
      </button>
      <span
        data-part="count"
        aria-label={`${openIn(p.id)} open`}
        className="pointer-events-none absolute top-1 right-1 flex h-5 min-w-5 items-center justify-center rounded-md px-1 text-xs tabular-nums text-sidebar-foreground"
      >
        {openIn(p.id)}
      </span>
    </SidebarMenuSubItem>
  );
}

function NavItem({
  target,
  route,
  go,
  icon,
  label,
  count,
  drop,
  close,
}: {
  target: Route;
  route: Route;
  go: (r: Route) => void;
  icon: ReactNode;
  label: string;
  count: ReactNode;
  drop?: ReturnType<typeof useDropTarget>;
  close: () => void;
}) {
  const active = sameRoute(route, target);
  return (
    <SidebarMenuItem {...(drop?.handlers ?? {})}>
      <SidebarMenuButton asChild isActive={active} className={drop?.over ? DROP_RING : ""}>
        <a
          href={hrefOf(target)}
          aria-current={active ? "page" : undefined}
          onClick={(e) => {
            e.preventDefault();
            go(target);
            close();
          }}
        >
          {icon}
          <span>{label}</span>
        </a>
      </SidebarMenuButton>
      {count}
    </SidebarMenuItem>
  );
}

export default function AppSidebar(props: Props) {
  const { route, projects, openMine, openAll, go, onDropTask } = props;
  const mineDrop = useDropTarget(null, onDropTask);
  const { isMobile, setOpenMobile } = useSidebar();
  // On a phone the sidebar is a sheet: close it once a view is chosen.
  const close = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <Sidebar>
      <nav aria-label="Views" className="flex min-h-0 flex-1 flex-col">
        <SidebarHeader>
          <div className="flex items-center gap-2 px-2 py-1.5 text-base font-semibold">
            <ListTodoIcon aria-hidden className="size-5" />
            Todos
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                <NavItem
                  target={{ kind: "mine" }}
                  route={route}
                  go={go}
                  close={close}
                  icon={<UserIcon aria-hidden />}
                  label="My tasks"
                  count={<Count n={openMine} label="open" />}
                  drop={mineDrop}
                />
                <NavItem
                  target={{ kind: "all" }}
                  route={route}
                  go={go}
                  close={close}
                  icon={<ListChecksIcon aria-hidden />}
                  label="All tasks"
                  count={<Count n={openAll} label="open" />}
                />
                <div className="h-3" aria-hidden />
                <NavItem
                  target={{ kind: "projects" }}
                  route={route}
                  go={go}
                  close={close}
                  icon={<FoldersIcon aria-hidden />}
                  label="Projects"
                  count={<Count n={projects.length} label={projects.length === 1 ? "project" : "projects"} />}
                />
                {projects.length > 0 && (
                  <SidebarMenuItem>
                    <SidebarMenuSub aria-label="Project list" className="mr-0 pr-0">
                      {projects.map((p) => (
                        <ProjectItem key={p.id} {...props} p={p} close={close} />
                      ))}
                    </SidebarMenuSub>
                  </SidebarMenuItem>
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </nav>
    </Sidebar>
  );
}
