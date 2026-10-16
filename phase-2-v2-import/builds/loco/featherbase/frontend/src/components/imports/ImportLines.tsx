import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError, get, post } from "@/api/client";
import { getToken } from "@/auth/token";
import type { ImportLineView } from "@/bindings/ImportLineView";
import type { UndoView } from "@/bindings/UndoView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LineActions } from "./LineActions";

/** Downloads the original file; the token travels in a header, never in a URL. */
async function downloadOriginal(line: ImportLineView) {
  const res = await fetch(`/api/imports/${line.id}/original`, { headers: { Authorization: `Bearer ${getToken()}` } });
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = line.file_name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Says what undoing would do; Cancel closes it, a refusal can't be confirmed. */
function UndoDialog({ line, onClose, onUndone }: { line: ImportLineView; onClose: () => void; onUndone: () => void }) {
  const warning = useQuery({ queryKey: ["undo", line.id], queryFn: () => get<UndoView>(`/api/imports/${line.id}/undo`) });
  const undo = useMutation({ mutationFn: () => post(`/api/imports/${line.id}/undo`, {}), onSuccess: onUndone });
  const refused = warning.data?.refused ?? (undo.error instanceof ApiClientError ? undo.error.message : null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Undo the import of {line.file_name}?</DialogTitle>
          <DialogDescription>Undoing can't be reversed.</DialogDescription>
        </DialogHeader>
        {warning.data?.sentences.map((s) => (
          <p key={s} className="text-sm">
            {s}
          </p>
        ))}
        {refused && <p className="text-sm text-destructive">{refused}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!warning.data || !!refused || undo.isPending} onClick={() => undo.mutate()}>
            Undo import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** History lines: a table's Imports tab, or the app's Imports page. */
export function ImportLines({ lines, showTable }: { lines: ImportLineView[]; showTable?: boolean }) {
  const qc = useQueryClient();
  const [undoing, setUndoing] = useState<ImportLineView | null>(null);
  if (lines.length === 0) return <p className="text-sm text-muted-foreground">No imports yet.</p>;
  return (
    <div className="rounded border">
      {undoing && (
        <UndoDialog
          line={undoing}
          onClose={() => setUndoing(null)}
          onUndone={() => {
            setUndoing(null);
            void qc.invalidateQueries();
          }}
        />
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>File</TableHead>
            {showTable && <TableHead>Table</TableHead>}
            <TableHead>Who</TableHead>
            <TableHead>When</TableHead>
            <TableHead>What happened</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((l) => (
            <TableRow key={l.id}>
              <TableCell>{l.file_name}</TableCell>
              {showTable && (
                <TableCell>
                  {l.table_name}
                  {l.table_removed && (
                    <Badge variant="outline" className="ml-2">
                      table removed
                    </Badge>
                  )}
                </TableCell>
              )}
              <TableCell>{l.who}</TableCell>
              <TableCell className="whitespace-nowrap">{l.when}</TableCell>
              <TableCell>
                <div>
                  {l.status === "done" || l.status === "undone" ? l.summary : (l.progress_text ?? l.status)}
                  {l.status === "interrupted" && <span className="text-destructive"> Interrupted{l.stopped_because ? `: ${l.stopped_because}` : ""}</span>}
                </div>
                {l.more_to_fix_text && <div className="text-xs text-amber-700">{l.more_to_fix_text}</div>}
                {l.left_to_fix && <div className="text-xs text-muted-foreground">{l.left_to_fix}</div>}
                {l.undone_text && <div className="text-xs text-muted-foreground">{l.undone_text}</div>}
              </TableCell>
              <TableCell>
                <div className="flex justify-end gap-2">
                  <LineActions line={l} />
                  {l.can_download && (
                    <Button size="sm" variant="outline" onClick={() => void downloadOriginal(l)}>
                      Download file
                    </Button>
                  )}
                  {l.can_undo && (
                    <Button size="sm" variant="ghost" onClick={() => setUndoing(l)}>
                      Undo
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
