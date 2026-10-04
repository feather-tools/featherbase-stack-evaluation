import { ArrowDownIcon, FlagIcon, FolderIcon, MinusIcon, MoreHorizontalIcon, PencilIcon, Trash2Icon, UserIcon } from "lucide-react";
import type { DragEvent } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import type { todo } from "../lib/client.ts";

import { DRAG_TYPE, LABEL, NEXT_PRIORITY, PRIORITIES, type Priority } from "../tasks.ts";

type Todo = todo.Todo;

// Word and icon carry the meaning; colour only helps.
const BADGE: Record<Priority, { Icon: typeof FlagIcon; className: string }> = {
  high: { Icon: FlagIcon, className: "bg-priority-high-bg text-priority-high-fg border-priority-high-border" },
  normal: { Icon: MinusIcon, className: "bg-muted text-muted-foreground border-border" },
  low: { Icon: ArrowDownIcon, className: "bg-priority-low-bg text-priority-low-fg border-priority-low-border" },
};


interface Props {
  t: Todo;
  projects: todo.Project[];
  // "My tasks" or the project's name, shown in All tasks.
  where?: string;
  selected: boolean;
  selecting: boolean;
  onSelect: (on: boolean) => void;
  onToggle: () => void;
  onPriority: (p: Priority) => void;
  onMove: (projectId: number | null) => void;
  onRename: () => void;
  onDelete: () => void;
  // Set by a menu choice that moves focus itself, so the menu doesn't
  // return focus to its button afterwards.
  menuMovesFocus: { current: boolean };
}

// One task: select box (on hover, focus or while selecting), the round done
// check, the title, where it lives, its priority badge and its actions menu.
export default function TaskRow(props: Props) {
  const { t, projects, where, selected, selecting, onSelect, onToggle, onPriority, onMove, onRename, onDelete } = props;
  const titleId = `todo-title-${t.id}`;
  const urgent = t.priority === "high" && !t.done;
  const { Icon, className: badgeClass } = BADGE[t.priority];
  const targets = [{ id: null, title: "My tasks" }, ...projects].filter((p) => p.id !== t.projectId);

  const onDragStart = (e: DragEvent) => {
    e.dataTransfer.setData(DRAG_TYPE, String(t.id));
    e.dataTransfer.effectAllowed = "move";
  };

  return (
    <div
      draggable
      onDragStart={onDragStart}
      data-urgent={urgent || undefined}
      className={`group/row flex items-center gap-3 px-3 py-2.5 transition-colors hover:bg-muted/50 focus-within:bg-muted/40 ${
        urgent ? "shadow-[inset_3px_0_0_var(--urgent)]" : ""
      }`}
    >
      {/* Takes no room until the row is hovered or focused, or a selection is
          active. A touch screen can't hover, so there it always shows. */}
      <span
        className={`-mr-3 flex shrink-0 transition-[width,margin] duration-150 ${
          selecting
            ? "mr-0 w-4"
            : "w-0 group-hover/row:mr-0 group-hover/row:w-4 group-focus-within/row:mr-0 group-focus-within/row:w-4 pointer-coarse:mr-0 pointer-coarse:w-4"
        }`}
      >
        <Checkbox
          aria-label="Select"
          aria-describedby={titleId}
          checked={selected}
          onCheckedChange={(on) => onSelect(on === true)}
          className={
            selecting
              ? "visible"
              : "invisible group-hover/row:visible group-focus-within/row:visible pointer-coarse:visible"
          }
        />
      </span>
      <Checkbox
        aria-label="Done"
        aria-describedby={titleId}
        data-action="done"
        checked={t.done}
        onCheckedChange={onToggle}
        className="size-[18px] rounded-full border-muted-foreground/70"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span
          id={titleId}
          data-part="title"
          title="Double-click to rename"
          className={`[overflow-wrap:anywhere] ${t.done ? "text-muted-foreground line-through" : urgent ? "font-medium" : ""}`}
          onDoubleClick={onRename}
        >
          {t.title}
        </span>
        {(t.createdBy || t.updatedBy) && (
          <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {t.createdBy && <span>Created by {t.createdBy}</span>}
            {t.updatedBy && <span>Last changed by {t.updatedBy}</span>}
          </span>
        )}
      </div>
      {where !== undefined && (
        <span data-part="where" className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
          {where}
        </span>
      )}
      <button
        type="button"
        aria-label={`Priority: ${LABEL[t.priority]}`}
        aria-describedby={titleId}
        data-action="priority"
        onClick={() => onPriority(NEXT_PRIORITY[t.priority])}
        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors hover:brightness-95 ${
          t.done ? "border-dashed" : ""
        } ${badgeClass}`}
      >
        <Icon aria-hidden className="size-3" />
        {LABEL[t.priority]}
      </button>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Task actions" aria-describedby={titleId} data-action="actions">
            <MoreHorizontalIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          loop
          align="end"
          className="w-52"
          onCloseAutoFocus={(e) => {
            if (props.menuMovesFocus.current) e.preventDefault();
            props.menuMovesFocus.current = false;
          }}
        >
          <DropdownMenuItem onSelect={onRename}>
            <PencilIcon aria-hidden /> Rename
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <FlagIcon aria-hidden /> Priority
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={t.priority} onValueChange={(v) => onPriority(v as Priority)}>
                {PRIORITIES.map((p) => (
                  <DropdownMenuRadioItem key={p.value} value={p.value}>
                    {p.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs text-muted-foreground">Move to</DropdownMenuLabel>
          {targets.map((p) => (
            <DropdownMenuItem key={p.id ?? "mine"} onSelect={() => onMove(p.id)}>
              {p.id === null ? <UserIcon aria-hidden /> : <FolderIcon aria-hidden />}
              <span className="truncate">{p.title}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            <Trash2Icon aria-hidden /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
