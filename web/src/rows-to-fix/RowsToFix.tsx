import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { $api, ensureCsrfCookie, fetchClient, messageOf } from "@/api/client";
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
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [message, setMessage] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const query = { source, problem, status };
  const page = $api.useQuery("get", "/api/tables/{table_id}/rows-to-fix", {
    params: { path: { table_id: tableId }, query },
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
        <Select value={source ? String(source) : ALL} onValueChange={(v) => setSource(v === ALL ? undefined : Number(v))}>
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
        <Select value={problem ?? ALL} onValueChange={(v) => setProblem(v === ALL ? undefined : v)}>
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
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-36" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="added">Added</SelectItem>
            <SelectItem value="discarded">Discarded</SelectItem>
          </SelectContent>
        </Select>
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
    </div>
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

/** One waiting row. A cell's draft lives here while it is edited, so a
 * background refetch never replaces what the editor has open. */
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
  const [shown, setShown] = useState<Row>(row);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [reason, setReason] = useState("");
  // The editor keeps the row its own save returned until a refetch brings a newer version.
  const current = shown.version >= row.version ? shown : row;

  async function post(path: string, body: object) {
    setError(null);
    const token = await ensureCsrfCookie();
    const r = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-CSRFToken": token ?? "" },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    if (!r.ok) {
      setError(messageOf(data));
      if (data.row) setShown(data.row); // the row as it is now, with its version
      return null;
    }
    setShown(data);
    setDrafts({});
    onChanged();
    return data as Row;
  }

  const commit = (columnId: number) => {
    if (!(columnId in drafts)) return;
    void post(`/api/rows-to-fix/${row.id}/edit`, { cells: { [columnId]: drafts[columnId] }, version: current.version });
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
        </TableCell>
        {current.cells.map((c) => (
          <TableCell
            key={c.column_id}
            className={c.problem ? "bg-destructive/10" : ""}
            title={c.original !== c.shown ? `In the file: ${c.original}` : undefined}
          >
            {canFix ? (
              <Input
                aria-label={`${c.column} of row ${row.row_number}`}
                aria-invalid={!!c.problem}
                className="h-8 min-w-28"
                value={drafts[c.column_id] ?? c.shown}
                onChange={(e) => setDrafts({ ...drafts, [c.column_id]: e.target.value })}
                onBlur={() => commit(c.column_id)}
                onKeyDown={(e) => e.key === "Enter" && commit(c.column_id)}
              />
            ) : (
              <span>{c.shown}</span>
            )}
          </TableCell>
        ))}
        <TableCell className="min-w-56 text-sm">
          {current.status === "open" ? current.reason : current.status === "discarded" ? `Discarded: ${current.discard_reason}` : "Added"}
          {current.fits_now && <Badge className="ml-2">Fits now</Badge>}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
        </TableCell>
        <TableCell className="whitespace-nowrap">
          {canFix && current.fits_now && (
            <Button size="sm" onClick={() => post(`/api/rows-to-fix/${row.id}/save`, { version: current.version })}>
              Save
            </Button>
          )}
          {canFix && (
            <Button variant="ghost" size="sm" onClick={() => setDiscarding(!discarding)}>
              Discard
            </Button>
          )}
        </TableCell>
      </TableRow>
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
