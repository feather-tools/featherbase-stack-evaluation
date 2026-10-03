import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError, get, post, request } from "@/api/client";
import { getToken } from "@/auth/token";
import { browserTimeZone } from "@/lib/browser";
import type { RowToFixView } from "@/bindings/RowToFixView";
import type { RowsToFixView } from "@/bindings/RowsToFixView";
import type { FixOffer } from "@/bindings/FixOffer";
import type { ColumnHeader } from "@/bindings/ColumnHeader";
import type { NamedRef } from "@/bindings/NamedRef";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const select = "h-8 rounded-md border bg-transparent px-2 text-sm";

/** A row's comments, and a box to add one (anyone who can view the table). */
function Comments({ row, onAdded }: { row: RowToFixView; onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const add = useMutation({
    mutationFn: () => post(`/api/rows-to-fix/${row.id}/comments`, { text }),
    onSuccess: () => {
      setText("");
      onAdded();
    },
  });
  return (
    <div className="text-xs">
      <button type="button" className="text-primary hover:underline" onClick={() => setOpen(!open)}>
        {row.comments.length === 0 ? "Comment" : `${row.comments.length} comment${row.comments.length === 1 ? "" : "s"}`}
      </button>
      {open && (
        <div className="mt-1 space-y-1">
          {row.comments.map((c, i) => (
            <div key={i}>
              <span className="font-medium">{c.who}</span> <span className="text-muted-foreground">{c.when}</span>: {c.text}
            </div>
          ))}
          <div className="flex gap-1">
            <Input
              aria-label={`Comment on row ${row.row_number}`}
              className="h-7"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && text.trim() !== "" && add.mutate()}
            />
            <Button size="sm" variant="outline" disabled={text.trim() === "" || add.isPending} onClick={() => add.mutate()}>
              Add
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Asks why a row is discarded. Cancel closes it without discarding. */
function DiscardDialog({ row, onClose, onDiscarded }: { row: RowToFixView | null; onClose: () => void; onDiscarded: () => void }) {
  const [reason, setReason] = useState("");
  const discard = useMutation({
    mutationFn: (r: RowToFixView) => post(`/api/rows-to-fix/${r.id}/discard`, { reason }),
    onSuccess: () => {
      setReason("");
      onDiscarded();
    },
  });
  const close = () => {
    setReason("");
    discard.reset();
    onClose();
  };
  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discard row {row?.row_number}?</DialogTitle>
          <DialogDescription>It won't be added to the table. Say why, so others know.</DialogDescription>
        </DialogHeader>
        <Input aria-label="Reason" placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        {discard.error && <p className="text-sm text-destructive">{discard.error instanceof ApiClientError ? discard.error.message : String(discard.error)}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={reason.trim() === "" || discard.isPending} onClick={() => row && discard.mutate(row)}>
            Discard
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One waiting row being edited. The editor keeps the version it opened with
 * and its typed text: a refetch never replaces either, so a stale save is
 * refused by the server ("Asha changed this row…") with the typed text kept.
 */
function RowEditor({ row, columns, onDone }: { row: RowToFixView; columns: ColumnHeader[]; onDone: () => void }) {
  // The row as this editor last saw it: a refetch never replaces it, but
  // the editor's own save that leaves the row open does (its new version
  // and cells become the base for the next Enter).
  const [opened, setOpened] = useState(row);
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(opened.cells.map((c) => [String(c.column_id), c.text])));
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState<RowToFixView | null>(null);
  const save = useMutation({
    mutationFn: () =>
      request<RowToFixView>("PATCH", `/api/rows-to-fix/${opened.id}`, {
        version: opened.version,
        cells: opened.cells.filter((c) => texts[String(c.column_id)] !== c.text).map((c) => ({ column_id: c.column_id, text: texts[String(c.column_id)] })),
      }),
    onSuccess: (r) => {
      if (r.status === "open") {
        setOpened(r);
        setNow(null);
        setMessage(r.reason || (r.fits_now ? "Fits now; saving it needs a right you don't have." : null));
      } else onDone();
    },
    onError: (e) => {
      setMessage(e instanceof ApiClientError ? e.message : "The change wasn't saved.");
      // A stale save: the server sends the row as it is now.
      const current = e instanceof ApiClientError && e.status === 409 ? (e.details as RowToFixView | undefined) : undefined;
      setNow(current?.cells ? current : null);
    },
  });
  return (
    <TableRow className="bg-amber-50/60 dark:bg-amber-950/20">
      <TableCell className="text-muted-foreground">{opened.row_number}</TableCell>
      {columns.map((col) => (
        <TableCell key={col.id}>
          <Input
            aria-label={`${col.name} of row ${opened.row_number}`}
            className="h-8 min-w-24"
            value={texts[String(col.id)] ?? ""}
            onChange={(e) => setTexts((t) => ({ ...t, [String(col.id)]: e.target.value }))}
            onKeyDown={(e) => e.key === "Enter" && save.mutate()}
          />
        </TableCell>
      ))}
      <TableCell colSpan={2}>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
            Save changes
          </Button>
          <Button size="sm" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </div>
        {message && <p className="mt-1 text-xs text-destructive">{message}</p>}
        {now && (
          <p className="mt-1 text-xs text-muted-foreground" aria-label="The row as it is now">
            Now: {now.cells.map((c) => `${columns.find((col) => col.id === c.column_id)?.name ?? ""} “${c.text}”`).join(" · ")}
            {now.reason ? ` — ${now.reason}` : ""}
          </p>
        )}
      </TableCell>
    </TableRow>
  );
}

function GroupFixes({ table, fixes, selected, onApplied }: { table: number; fixes: FixOffer[]; selected: number[]; onApplied: () => void }) {
  const [fillWith, setFillWith] = useState<Record<number, string>>({});
  const apply = useMutation({
    mutationFn: (f: FixOffer) =>
      post(`/api/tables/${table}/rows-to-fix/fixes`, {
        kind: f.kind,
        column_id: f.column_id,
        value: f.kind === "fill" ? fillWith[f.column_id] ?? "" : f.value,
        rows: selected.length > 0 ? selected : undefined,
      }),
    onSuccess: onApplied,
  });
  if (fixes.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded border bg-muted/30 p-2 text-sm">
      <span className="text-muted-foreground">{selected.length > 0 ? `For the ${selected.length} selected rows:` : "Fix a group:"}</span>
      {fixes.map((f) =>
        f.kind === "fill" ? (
          <span key={`${f.kind}-${f.column_id}`} className="flex items-center gap-1">
            <Input aria-label="Fill with" placeholder="value" className="h-8 w-28" value={fillWith[f.column_id] ?? ""} onChange={(e) => setFillWith((m) => ({ ...m, [f.column_id]: e.target.value }))} />
            <Button size="sm" variant="outline" onClick={() => apply.mutate(f)} disabled={!fillWith[f.column_id]}>
              {f.label}
            </Button>
          </span>
        ) : (
          <Button key={`${f.kind}-${f.column_id}-${f.value ?? ""}`} size="sm" variant="outline" onClick={() => apply.mutate(f)}>
            {f.label}
          </Button>
        ),
      )}
      {apply.isError && <span className="text-destructive">{(apply.error as Error).message}</span>}
    </div>
  );
}

async function download(table: number, query: string) {
  // The token travels in a header, never in a URL.
  const res = await fetch(`/api/tables/${table}/rows-to-fix/export${query}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "rows-to-fix.xlsx";
  a.click();
  URL.revokeObjectURL(a.href);
}

export function RowsToFixTab({ table, initialImport }: { table: number; initialImport?: number }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState("open");
  const [importId, setImportId] = useState<number | undefined>(initialImport);
  const [problem, setProblem] = useState("");
  const [assigned, setAssigned] = useState("");
  const [page, setPage] = useState(1);
  const [assignee, setAssignee] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [discarding, setDiscarding] = useState<RowToFixView | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const params = new URLSearchParams({ status });
  if (importId) params.set("import", String(importId));
  if (problem) params.set("problem", problem);
  if (assigned) params.set("assigned", assigned);
  params.set("tz", browserTimeZone());
  params.set("page", String(page));
  const query = `?${params}`;
  const list = useQuery({ queryKey: ["rows-to-fix", table, query], queryFn: () => get<RowsToFixView>(`/api/tables/${table}/rows-to-fix${query}`) });
  const refresh = () => {
    setSelected([]);
    void qc.invalidateQueries({ queryKey: ["rows-to-fix", table] });
    void qc.invalidateQueries({ queryKey: ["table", String(table)] });
  };
  const people = useQuery({ queryKey: ["assignees", table], queryFn: () => get<NamedRef[]>(`/api/tables/${table}/rows-to-fix/assignees`) });
  const assign = useMutation({
    mutationFn: () => post(`/api/tables/${table}/rows-to-fix/assign`, { rows: selected, user_id: Number(assignee) }),
    onSuccess: refresh,
  });
  const act = useMutation({
    mutationFn: ({ row }: { row: RowToFixView }) => post(`/api/rows-to-fix/${row.id}/save`, {}),
    onSuccess: refresh,
  });
  const v = list.data;
  if (!v) return <p className="text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-3">
      <DiscardDialog
        row={discarding}
        onClose={() => setDiscarding(null)}
        onDiscarded={() => {
          setDiscarding(null);
          refresh();
        }}
      />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select aria-label="Status" className={select} value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="open">Open</option>
          <option value="added">Added</option>
          <option value="updated">Updated</option>
          <option value="unchanged">Unchanged</option>
          <option value="discarded">Discarded</option>
        </select>
        <select aria-label="Import" className={select} value={importId ?? ""} onChange={(e) => setImportId(e.target.value ? Number(e.target.value) : undefined)}>
          <option value="">Every import</option>
          {v.imports.map((i) => (
            <option key={i.id} value={i.id}>
              {i.file_name}
            </option>
          ))}
        </select>
        <select aria-label="Problem" className={select} value={problem} onChange={(e) => { setProblem(e.target.value); setPage(1); }}>
          <option value="">Every problem</option>
          {v.problems.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <select aria-label="Assigned" className={select} value={assigned} onChange={(e) => { setAssigned(e.target.value); setPage(1); }}>
          <option value="">Anyone's</option>
          <option value="me">Assigned to me</option>
          {people.data?.map((p) => (
            <option key={p.id} value={p.id}>
              Assigned to {p.name}
            </option>
          ))}
        </select>
        {v.can_fix && selected.length > 0 && (
          <span className="flex items-center gap-1">
            <select aria-label="Assign to" className={select} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="" disabled>
                Assign to…
              </option>
              {people.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" disabled={!assignee || assign.isPending} onClick={() => assign.mutate()}>
              Assign {selected.length}
            </Button>
          </span>
        )}
        <div className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => void download(table, query)}>
          Export the list
        </Button>
      </div>
      {status === "open" && v.can_fix && <GroupFixes table={table} fixes={v.fixes} selected={selected} onApplied={refresh} />}
      {act.isError && <p className="text-sm text-destructive">{(act.error as Error).message}</p>}
      {assign.isError && <p className="text-sm text-destructive">{(assign.error as Error).message}</p>}
      <div className="rounded border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">Row</TableHead>
              {v.columns.map((c) => (
                <TableHead key={c.id}>{c.name}</TableHead>
              ))}
              <TableHead>File</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {v.rows.map((r) =>
              editing === r.id ? (
                <RowEditor key={r.id} row={r} columns={v.columns} onDone={() => { setEditing(null); refresh(); }} />
              ) : (
                <TableRow key={r.id}>
                  <TableCell className="text-muted-foreground">
                    <label className="flex items-center gap-1">
                      {status === "open" && v.can_fix && (
                        <input type="checkbox" aria-label={`Select row ${r.row_number}`} checked={selected.includes(r.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, r.id] : s.filter((x) => x !== r.id)))} />
                      )}
                      {r.row_number}
                    </label>
                  </TableCell>
                  {r.cells.map((c) => {
                    const cell = (
                      <span className={c.problem ? "rounded bg-destructive/15 px-1 text-destructive" : ""}>
                        {c.text || (c.problem ? "—" : "")}
                      </span>
                    );
                    return (
                      <TableCell key={c.column_id} className="whitespace-pre-wrap">
                        {c.original !== undefined || c.problem ? (
                          <Tooltip>
                            <TooltipTrigger asChild>{cell}</TooltipTrigger>
                            <TooltipContent>
                              {c.problem && <div>{c.problem}</div>}
                              {c.original !== undefined && <div>In the file: {c.original || "(blank)"}</div>}
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          cell
                        )}
                      </TableCell>
                    );
                  })}
                  <TableCell className="text-xs text-muted-foreground">{r.file_name}</TableCell>
                  <TableCell className="space-y-1">
                    <div className="text-xs">{r.reason}</div>
                    {r.assigned_to && <div className="text-xs text-muted-foreground">Assigned to {r.assigned_to.name}</div>}
                    <Comments row={r} onAdded={refresh} />
                    {r.status === "open" ? (
                      <div className="flex flex-wrap gap-1">
                        {r.fits_now && <Badge>Fits now</Badge>}
                        {r.can_fix && (
                          <Button size="sm" variant="outline" onClick={() => setEditing(r.id)}>
                            Fix
                          </Button>
                        )}
                        {r.fits_now && r.can_save && (
                          <Button size="sm" onClick={() => act.mutate({ row: r })}>
                            Save
                          </Button>
                        )}
                        {r.can_fix && (
                          <Button size="sm" variant="ghost" onClick={() => setDiscarding(r)}>
                            Discard
                          </Button>
                        )}
                      </div>
                    ) : (
                      <Badge variant="secondary">
                        {r.status}
                        {r.discarded_reason ? `: ${r.discarded_reason}` : ""}
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ),
            )}
          </TableBody>
        </Table>
        {v.rows.length === 0 && <p className="p-4 text-sm text-muted-foreground">No rows here.</p>}
      </div>
      {v.total > v.page_size && (
        <div className="flex items-center gap-2 text-sm">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span>
            Page {v.page} of {Math.ceil(v.total / v.page_size)} · {v.total.toLocaleString("en")} rows
          </span>
          <Button variant="outline" size="sm" disabled={page * v.page_size >= v.total} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
