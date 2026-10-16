import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { post } from "@/api/client";
import type { ImportChoices } from "@/bindings/ImportChoices";
import type { ImportLineView } from "@/bindings/ImportLineView";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { browserSettings } from "@/lib/browser";
import type { useReview } from "./useReview";
import { Blocking, Nav } from "./Nav";

export function PreviewStep({ review, uploadId, choices, onBack, onStarted }: { review: ReturnType<typeof useReview>; uploadId: string; choices: ImportChoices; onBack: () => void; onStarted: (id: number) => void }) {
  const r = review.data;
  const [typed, setTyped] = useState("");
  const start = useMutation({
    // The counts and rows sent are those on screen: Import is disabled
    // until the review for these exact choices has arrived.
    mutationFn: () =>
      post<ImportLineView>("/api/imports", {
        upload: uploadId,
        choices,
        browser: browserSettings(),
        previewed_to_fix_rows: r?.preview.to_fix_rows ?? [],
        typed_count: r?.preview.confirm_count != null ? Number(typed) : undefined,
        // The columns the preview mapped to: a column gone since stops the import.
        mapped: (r?.columns ?? []).filter((c) => c.maps_to != null).map((c) => ({ column_id: c.maps_to!, name: c.name })),
      }),
    onSuccess: (line) => onStarted(line.id),
  });
  if (!r) return <p className="text-muted-foreground">Loading…</p>;
  const p = r.preview;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Preview</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-lg font-medium" data-testid="counts">
          {p.counts_text}
        </p>
        {p.groups.length > 0 && (
          <ul className="list-disc pl-5 text-sm">
            {p.groups.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
        )}
        {p.left_out && <p className="text-sm text-muted-foreground">{p.left_out}</p>}
        {p.warning && <p className="text-sm text-amber-700">{p.warning}</p>}
        {p.confirm_count != null && (
          <label className="flex items-center gap-2 text-sm">
            Type {p.confirm_count} to confirm
            <Input aria-label="Number of rows to update" className="h-8 w-32" inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
        )}
        <Blocking messages={r.blocking} />
        {start.isError && <p className="text-sm text-destructive">{(start.error as Error).message}</p>}
        <Nav onBack={onBack} onNext={() => start.mutate()} nextLabel={start.isPending ? "Starting…" : p.button_label} nextDisabled={!review.settled || !r.can_import || start.isPending || (p.confirm_count != null && typed.trim() !== String(p.confirm_count))} />
      </CardContent>
    </Card>
  );
}
