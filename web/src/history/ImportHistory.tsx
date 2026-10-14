import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { $api, fetchClient, messageOf } from "@/api/client";
import type { components } from "@/api/schema";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Line = components["schemas"]["HistoryLine"];

/** A table's Imports tab: every import into it, newest first. */
export function ImportsTab({ tableId }: { tableId: number }) {
  const lines = $api.useQuery("get", "/api/tables/{table_id}/imports", { params: { path: { table_id: tableId } } });
  if (lines.isPending) return <p className="text-muted-foreground">Loading…</p>;
  if (lines.error) return <p role="alert">{messageOf(lines.error)}</p>;
  return <ImportLines lines={lines.data.lines} label="Imports" />;
}

/** The app's Imports page, for admins: every import, removed tables' too. */
export function ImportsPage() {
  const lines = $api.useQuery("get", "/api/imports");
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">Imports</h1>
      {lines.isPending ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : lines.error ? (
        <p role="alert">{messageOf(lines.error)}</p>
      ) : (
        <ImportLines lines={lines.data.lines} label="Every import" showTable />
      )}
    </div>
  );
}

function ImportLines({ lines, label, showTable }: { lines: Line[]; label: string; showTable?: boolean }) {
  const [undoing, setUndoing] = useState<Line | null>(null);
  if (lines.length === 0) return <p className="text-muted-foreground">No imports yet.</p>;
  return (
    <div className="rounded-md border bg-background">
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            <TableHead>File</TableHead>
            {showTable && <TableHead>Table</TableHead>}
            <TableHead>By</TableHead>
            <TableHead>When</TableHead>
            <TableHead>Rows</TableHead>
            <TableHead>Status</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((l) => (
            <TableRow key={l.id} aria-label={`Import of ${l.file_name}`}>
              <TableCell>{l.file_name}</TableCell>
              {showTable && (
                <TableCell>
                  {l.table_removed || !l.table_id ? (
                    <span>
                      {l.table_name} <Badge variant="outline">table removed</Badge>
                    </span>
                  ) : (
                    <Link to="/tables/$tableId" params={{ tableId: String(l.table_id) }} search={{}} className="underline">
                      {l.table_name}
                    </Link>
                  )}
                </TableCell>
              )}
              <TableCell>{l.by}</TableCell>
              <TableCell className="whitespace-nowrap">{l.when}</TableCell>
              <TableCell>
                <div>{l.counts}</div>
                {l.left_to_fix && l.table_id && !l.table_removed ? (
                  <Link
                    to="/tables/$tableId"
                    params={{ tableId: String(l.table_id) }}
                    search={{ tab: "fix", source: l.id }}
                    className="text-sm underline"
                  >
                    {l.left_to_fix}
                  </Link>
                ) : (
                  l.left_to_fix && <div className="text-sm text-muted-foreground">{l.left_to_fix}</div>
                )}
              </TableCell>
              <TableCell>
                {l.progress ?? l.status}
                {l.stopped_because && <div className="text-sm text-muted-foreground">{l.stopped_because}</div>}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right">
                {l.can_download && (
                  <Button variant="ghost" size="sm" asChild>
                    <a href={`/api/imports/${l.id}/file`} download>
                      Download file
                    </a>
                  </Button>
                )}
                {l.can_undo && (
                  <Button variant="ghost" size="sm" onClick={() => setUndoing(l)}>
                    Undo
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {undoing && <UndoDialog line={undoing} onClose={() => setUndoing(null)} />}
    </div>
  );
}

function UndoDialog({ line, onClose }: { line: Line; onClose: () => void }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const warning = $api.useQuery("get", "/api/imports/{import_id}/undo", {
    params: { path: { import_id: line.id } },
  });
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true);
    const { data, error } = await fetchClient.POST("/api/imports/{import_id}/undo", {
      params: { path: { import_id: line.id } },
    });
    setBusy(false);
    if (error) {
      setRefused(messageOf(error));
      return;
    }
    onClose();
    // An undo that sent the table to the trash: its page is gone, the trash has it.
    if (data.table_removed) await navigate({ to: "/trash" });
    await queryClient.invalidateQueries();
  };
  const w = warning.data;
  const why = refused ?? w?.refused ?? null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Undo the import of {line.file_name}?</DialogTitle>
          <DialogDescription>{w ? w.text : "Loading…"}</DialogDescription>
        </DialogHeader>
        {w?.others && <p>{w.others}</p>}
        {w?.updated && <p>{w.updated}</p>}
        {warning.error && <p role="alert">{messageOf(warning.error)}</p>}
        {why && (
          <p role="alert" className="text-destructive">
            {why}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep it
          </Button>
          <Button variant="destructive" disabled={!w || busy || Boolean(w?.refused)} onClick={confirm}>
            Undo import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
