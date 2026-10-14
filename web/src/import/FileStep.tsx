import { useState } from "react";
import { ensureCsrfCookie, messageOf } from "@/api/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Review } from "./types";

// Mirrors the server's UPLOAD_LIMIT_BYTES, so a large file is refused before it is sent.
const LIMIT = 50 * 1024 * 1024;

/** Step 1: choose a file. Checks the size before uploading (design §5). */
export function FileStep({ moduleId, onUploaded }: { moduleId?: number; onUploaded: (r: Review) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setError(null);
    if (file.size > LIMIT) {
      setError("This file is larger than 50 MB.");
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.append("file", file);
    if (moduleId) form.append("started_from", String(moduleId));
    try {
      const token = await ensureCsrfCookie();
      const r = await fetch("/api/uploads", {
        method: "POST",
        body: form,
        credentials: "same-origin",
        headers: {
          "X-CSRFToken": token ?? "",
          "X-Time-Zone": Intl.DateTimeFormat().resolvedOptions().timeZone,
          "X-Locale": navigator.language,
        },
      });
      const body = await r.json().catch(() => ({ message: "Something went wrong." }));
      if (!r.ok) setError(messageOf(body));
      else onUploaded(body as Review);
    } catch {
      setError("The upload didn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import from Excel or CSV</CardTitle>
        <CardDescription>Upload an .xlsx or .csv file of up to 50 MB.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed p-10 text-center hover:bg-muted/50">
          <span className="font-medium">Choose a file</span>
          <span className="text-sm text-muted-foreground">or drop it here</span>
          <input
            type="file"
            className="sr-only"
            aria-label="Spreadsheet file"
            accept=".xlsx,.csv,.xls"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = "";
            }}
          />
        </label>
        {busy && <p className="text-sm text-muted-foreground">Reading the file…</p>}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div>
          <Button variant="ghost" onClick={() => history.back()}>
            Cancel
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
