import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { $api, browserHeaders, ensureCsrfCookie, fetchClient, messageOf } from "@/api/client";
import type { components } from "@/api/schema";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Page = components["schemas"]["RowsToFixPage"];
type Row = components["schemas"]["WaitingRow"];
type Fix = components["schemas"]["Fix"];

const ALL = "all";

/** A table's Rows to fix: every waiting row, its problem cells and reasons;
 * fix a row by typing, or a group at once; discard; export. */
export function RowsToFix({ tableId, source: initialSource }: { tableId: number; source?: number }) {
  const [source, setSource] = useState<number | undefined>(initialSource);
  const [problem, setProblem] = useState<string | undefined>();
  const [status, setStatus] = useState("open");
  const [assignee, setAssignee] = useState<string | undefined>();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [message, setMessage] = useState<string | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const queryClient = useQueryClient();
  const query = { source, problem, status, assignee };
  const page = $api.useQuery("get", "/api/tables/{table_id}/rows-to-fix", {
    params: { path: { table_id: tableId }, query: { ...query, page: pageNo } },
  });
  const refresh = () => queryClient.invalidateQueries();

  if (page.isPending) return <p className="text-muted-foreground">Loading…</p>;
  if (page.error) return <p role="alert">{messageOf(page.error)}</p>;
  const p: Page = page.data;
  const exportUrl = `/api/tables/${tableId}/rows-to-fix/export?${new URLSearchParams(
    Object.entries(query).filter(([, v]) => v !== undefined) as [string, string][],
  )}`;

  async function groupFix(fix: Fix, value?: string) {
    setMessage(null);
    const { data, error } = await fetchClient.POST("/api/tables/{table_id}/rows-to-fix/group-fix", {
      params: { path: { table_id: tableId } },
      body: { fix: fix.id, value: value ?? null, rows: selected.size ? [...selected] : null },
    });
    if (error) setMessage(messageOf(error));
    else setMessage(`${data.saved} saved${data.still_open ? ` · ${data.still_open} still to fix` : ""}`);
    setSelected(new Set());
    await refresh();
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={source ? String(source) : ALL} onValueChange={(v) => { setSource(v === ALL ? undefined : Number(v)); setPageNo(1); }}>
          <SelectTrigger className="w-56" aria-label="Filter by import">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Every import</SelectItem>
            {p.imports.map((i) => (
              <SelectItem key={i.id} value={String(i.id)}>
                {i.file_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={problem ?? ALL} onValueChange={(v) => { setProblem(v === ALL ? undefined : v); setPageNo(1); }}>
          <SelectTrigger className="w-64" aria-label="Filter by problem">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Every problem</SelectItem>
            {p.problems.map((reason) => (
              <SelectItem key={reason} value={reason}>
                {reason}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => { setStatus(v); setPageNo(1); }}>
          <SelectTrigger className="w-36" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="added">Added</SelectItem>
            <SelectItem value="updated">Updated</SelectItem>
            <SelectItem value="discarded">Discarded</SelectItem>
          </SelectContent>
        </Select>
        <Select value={assignee ?? ALL} onValueChange={(v) => { setAssignee(v === ALL ? undefined : v); setPageNo(1); }}>
          <SelectTrigger className="w-44" aria-label="Filter by person">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Anyone</SelectItem>
            <SelectItem value="me">Assigned to me</SelectItem>
            {p.people.map((person) => (
              <SelectItem key={person.id} value={String(person.id)}>
                Assigned to {person.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {p.can_fix && status === "open" && p.rows.length > 0 && (
          <AssignControl
            tableId={tableId}
            rows={selected.size ? [...selected] : source ? null : p.rows.map((r) => r.id)}
            source={selected.size ? undefined : source}
            label={
              selected.size
                ? `the ${selected.size} selected`
                : source
                  ? `the rows from ${p.imports.find((i) => i.id === source)?.file_name ?? "this import"}`
                  : `the ${p.rows.length} rows shown`
            }
            onDone={async (text) => {
              setMessage(text);
              setSelected(new Set());
              await refresh();
            }}
          />
        )}
        <Button asChild variant="outline" size="sm">
          <a href={exportUrl} download>
            Export
          </a>
        </Button>
      </div>
      {status === "open" && p.fixes.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Fixes for a group of rows">
          {p.fixes.map((fix) => (fix.kind === "fill" ? <FillFix key={fix.id} fix={fix} onFill={(v) => groupFix(fix, v)} /> : (
            <Button key={fix.id} variant="secondary" size="sm" onClick={() => groupFix(fix)}>
              {fix.label}
            </Button>
          )))}
          {selected.size > 0 && <span className="text-sm text-muted-foreground">Only the {selected.size} selected</span>}
        </div>
      )}
      {message && (
        <Alert>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {p.rows.length === 0 ? (
        <p className="text-muted-foreground">{status === "open" ? "No rows are waiting." : "None."}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border bg-background">
          <Table aria-label="Rows to fix">
            <TableHeader>
              <TableRow>
                <TableHead className="w-8" />
                <TableHead>Row</TableHead>
                {p.columns.map((c) => (
                  <TableHead key={c.id}>{c.name}</TableHead>
                ))}
                <TableHead>Why</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {p.rows.map((r) => (
                <WaitingRowView
                  key={r.id}
                  row={r}
                  canFix={p.can_fix && r.status === "open"}
                  selected={selected.has(r.id)}
                  onSelect={(on) => {
                    const next = new Set(selected);
                    if (on) next.add(r.id);
                    else next.delete(r.id);
                    setSelected(next);
                  }}
                  onChanged={refresh}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {p.total > p.page_size && (
        <nav className="flex items-center gap-3" aria-label="Pages of rows to fix">
          <Button variant="outline" size="sm" disabled={p.page === 1} onClick={() => setPageNo(p.page - 1)}>
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Rows {((p.page - 1) * p.page_size + 1).toLocaleString("en-IN")}–
            {Math.min(p.page * p.page_size, p.total).toLocaleString("en-IN")} of {p.total.toLocaleString("en-IN")}
          </span>
          <Button variant="outline" size="sm" disabled={p.page * p.page_size >= p.total} onClick={() => setPageNo(p.page + 1)}>
            Next
          </Button>
        </nav>
      )}
    </div>
  );
}

function AssignControl({
  tableId,
  rows,
  source,
  label,
  onDone,
}: {
  tableId: number;
  rows: number[] | null;
  source?: number;
  label: string;
  onDone: (message: string) => void;
}) {
  const people = $api.useQuery("get", "/api/tables/{table_id}/rows-to-fix/assignees", {
    params: { path: { table_id: tableId }, query: { rows: rows ? rows.join(",") : undefined } },
  });
  const assign = async (value: string) => {
    const assignee = value === "nobody" ? null : Number(value);
    const { data, error } = await fetchClient.POST("/api/tables/{table_id}/rows-to-fix/assign", {
      params: { path: { table_id: tableId } },
      body: { assignee, rows: rows ?? null, source: source ?? null },
    });
    if (error) return onDone(messageOf(error));
    const who = assignee === null ? "no one" : people.data?.find((p) => p.id === assignee)?.name;
    onDone(`${data.assigned} ${data.assigned === 1 ? "row" : "rows"} assigned to ${who}`);
  };
  return (
    <Select value="" onValueChange={assign}>
      <SelectTrigger className="w-64" aria-label={`Assign ${label} to`}>
        <SelectValue placeholder={`Assign ${label} to…`} />
      </SelectTrigger>
      <SelectContent>
        {(people.data ?? []).map((person) => (
          <SelectItem key={person.id} value={String(person.id)}>
            {person.name}
          </SelectItem>
        ))}
        <SelectItem value="nobody">No one</SelectItem>
      </SelectContent>
    </Select>
  );
}

function FillFix({ fix, onFill }: { fix: Fix; onFill: (value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <span className="flex items-center gap-1">
      <Input aria-label={`${fix.label} value`} className="h-8 w-40" placeholder="Value" value={value} onChange={(e) => setValue(e.target.value)} />
      <Button variant="secondary" size="sm" disabled={!value.trim()} onClick={() => onFill(value)}>
        {fix.label}
      </Button>
    </span>
  );
}

/** One waiting row. While I edit, the row stays as it was when I started:
 * a refetch never changes the version my save is checked against, so a save
 * made meanwhile by someone else refuses mine (design review item 23). A
 * commit takes the draft at once, so Enter then Tab can't send it twice. */
function WaitingRowView({
  row,
  canFix,
  selected,
  onSelect,
  onChanged,
}: {
  row: Row;
  canFix: boolean;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onChanged: () => void;
}) {
  const [saved, setSaved] = useState<Row | null>(null); // the row as my own last request returned it
  const [base, setBase] = useState<Row | null>(null); // the row as it was when I started editing
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [discussing, setDiscussing] = useState(false);
  const [comment, setComment] = useState("");
  const [reason, setReason] = useState("");
  const newest = saved && saved.version >= row.version ? saved : row;
  const current = base ?? newest;

  async function post(path: string, body: object) {
    setError(null);
    const token = await ensureCsrfCookie();
    const r = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { ...browserHeaders(), "Content-Type": "application/json", "X-CSRFToken": token ?? "" },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    if (!r.ok) {
      setError(messageOf(data));
      if (data.row) setSaved(data.row); // the row as it is now
    } else {
      setSaved(data);
    }
    onChanged();
  }

  const edit = (columnId: number, text: string) => {
    if (!base) setBase(newest);
    setDrafts({ ...drafts, [columnId]: text });
  };

  const commit = () => {
    if (Object.keys(drafts).length === 0 || !base) return;
    const cells = drafts;
    const version = base.version;
    setDrafts({});
    setBase(null);
    void post(`/api/rows-to-fix/${row.id}/edit`, { cells, version });
  };

  return (
    <>
      <TableRow data-state={selected ? "selected" : undefined}>
        <TableCell>
          {canFix && <Checkbox aria-label={`Select row ${row.row_number}`} checked={selected} onCheckedChange={(v) => onSelect(v === true)} />}
        </TableCell>
        <TableCell className="tabular-nums">
          {row.row_number}
          <div className="text-xs text-muted-foreground">{row.file_name}</div>
          {current.status === "open" && <div className="text-xs text-muted-foreground">{current.action_label}</div>}
          {current.assignee && <div className="text-xs">Assigned to {current.assignee.name}</div>}
        </TableCell>
        {current.cells.map((c) => (
          <TableCell
            key={c.column_id}
            className={c.problem ? "bg-destructive/10" : ""}
            title={cellTitle(c)}
          >
            {canFix ? (
              <Input
                aria-label={`${c.column} of row ${row.row_number}`}
                aria-invalid={!!c.problem}
                className="h-8 min-w-28"
                value={drafts[c.column_id] ?? c.shown}
                onChange={(e) => edit(c.column_id, e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => e.key === "Enter" && commit()}
              />
            ) : (
              <span>{c.shown}</span>
            )}
          </TableCell>
        ))}
        <TableCell className="min-w-56 text-sm">
          {current.status === "open"
            ? current.reason
            : current.status === "discarded"
              ? `Discarded: ${current.discard_reason}`
              : current.status === "updated"
                ? "Updated"
                : "Added"}
          {current.fits_now && <Badge className="ml-2">Fits now</Badge>}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </TableCell>
        <TableCell className="whitespace-nowrap">
          {canFix && current.fits_now && current.can_save && (
            <Button size="sm" onClick={() => post(`/api/rows-to-fix/${row.id}/save`, { version: current.version })}>
              Save
            </Button>
          )}
          {canFix && (
            <Button variant="ghost" size="sm" onClick={() => setDiscarding(!discarding)}>
              Discard
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setDiscussing(!discussing)}>
            Comments ({newest.comments.length})
          </Button>
        </TableCell>
      </TableRow>
      {discussing && (
        <TableRow>
          <TableCell />
          <TableCell colSpan={current.cells.length + 3}>
            <ul className="grid gap-1 text-sm" aria-label={`Comments on row ${row.row_number}`}>
              {newest.comments.map((c, i) => (
                <li key={i}>
                  <span className="font-medium">{c.by}</span> <span className="text-muted-foreground">{c.when}</span>: {c.text}
                </li>
              ))}
            </ul>
            <div className="mt-2 flex items-center gap-2">
              <Input aria-label={`Comment on row ${row.row_number}`} placeholder="Add a comment" className="h-8 w-96" value={comment} onChange={(e) => setComment(e.target.value)} />
              <Button
                size="sm"
                disabled={!comment.trim()}
                onClick={async () => {
                  await post(`/api/rows-to-fix/${row.id}/comments`, { text: comment });
                  setComment("");
                }}
              >
                Comment
              </Button>
            </div>
          </TableCell>
        </TableRow>
      )}
      {discarding && (
        <TableRow>
          <TableCell />
          <TableCell colSpan={current.cells.length + 3}>
            <div className="flex items-center gap-2">
              <Input aria-label={`Why discard row ${row.row_number}`} placeholder="Why discard it?" className="h-8 w-72" value={reason} onChange={(e) => setReason(e.target.value)} />
              <Button size="sm" variant="destructive" disabled={!reason.trim()} onClick={() => post(`/api/rows-to-fix/${row.id}/discard`, { reason, version: current.version })}>
                Discard row {row.row_number}
              </Button>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

/** What a cell shows on hover: the file's value, and a held number's own value
 * when its format shows another (3.5 shown as 4). */
function cellTitle(c: Row["cells"][number]): string | undefined {
  const parts = [];
  if (c.original && c.original !== c.shown) parts.push(`In the file: ${c.original}`);
  if (c.held) parts.push(`Held as ${c.held}`);
  return parts.length ? parts.join(" · ") : undefined;
}
