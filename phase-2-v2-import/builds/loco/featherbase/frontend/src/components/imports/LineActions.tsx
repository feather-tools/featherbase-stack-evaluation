import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { post } from "@/api/client";
import type { ImportLineView } from "@/bindings/ImportLineView";
import type { UploadView } from "@/bindings/UploadView";
import { Button } from "@/components/ui/button";

/** "Run again" for an interrupted import, and "Import into <table>" when
 *  someone took the new table's name first. */
export function LineActions({ line }: { line: ImportLineView }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const again = useMutation({
    mutationFn: () => post<ImportLineView>(`/api/imports/${line.id}/run-again`, {}),
    onSuccess: () => void qc.invalidateQueries(),
  });
  const into = useMutation({
    mutationFn: () => post<UploadView>(`/api/imports/${line.id}/upload-again`, {}),
    onSuccess: (upload) => navigate("/import", { state: { upload, table: line.import_into?.id } }),
  });
  return (
    <span className="flex flex-wrap gap-2">
      {line.can_run_again && (
        <Button size="sm" variant="outline" disabled={again.isPending} onClick={() => again.mutate()}>
          Run again
        </Button>
      )}
      {line.import_into && (
        <Button size="sm" variant="outline" disabled={into.isPending} onClick={() => into.mutate()}>
          Import into {line.import_into.name}
        </Button>
      )}
      {again.isError && <span className="text-sm text-destructive">{(again.error as Error).message}</span>}
    </span>
  );
}
