import { useState } from "react";
import { ApiClientError, upload } from "@/api/client";
import type { UploadView } from "@/bindings/UploadView";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const LIMIT = 50 * 1024 * 1024;

export function FileStep({ onUploaded }: { onUploaded: (u: UploadView) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > LIMIT) {
      setError("This file is larger than 50 MB.");
      return;
    }
    setBusy(true);
    try {
      onUploaded(await upload<UploadView>("/api/uploads", file));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "The upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Choose a file</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <label
          className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed p-10 text-center hover:bg-muted/40"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void choose(e.dataTransfer.files[0]);
          }}
        >
          <span className="font-medium">{busy ? "Reading the file…" : "Drop an .xlsx or .csv file here, or click to choose"}</span>
          <span className="text-sm text-muted-foreground">Up to 50 MB and 50,000 rows</span>
          <input type="file" aria-label="File" className="sr-only" accept=".xlsx,.csv,.xls" onChange={(e) => void choose(e.target.files?.[0])} />
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
