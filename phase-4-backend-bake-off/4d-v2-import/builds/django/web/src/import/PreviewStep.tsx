import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Review } from "./types";

export function PreviewStep({
  review,
  stale,
  starting,
  error,
  onImport,
  onBack,
}: {
  review: Review;
  stale: boolean; // a newer review is loading: Import waits for it
  starting: boolean;
  error: string | null;
  onImport: (typedCount: number | null) => void;
  onBack: () => void;
}) {
  const p = review.preview;
  const [typed, setTyped] = useState("");
  const mustType = p.typed_count !== null && p.typed_count !== undefined;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Preview</h2>
        </CardTitle>
        <CardDescription>Nothing has been saved yet.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <p className="text-lg font-medium">{p.counts}</p>
        {p.left_out && <p className="text-sm text-muted-foreground">{p.left_out}</p>}
        {p.warning && (
          <Alert>
            <AlertDescription>{p.warning}</AlertDescription>
          </Alert>
        )}
        {mustType && (
          <label className="grid gap-1 text-sm">
            Type {p.typed_count} to import these rows
            <Input aria-label="Rows to update, typed" className="w-40" value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
        )}
        {p.groups.length > 0 && (
          <ul className="grid gap-1 text-sm" aria-label="Reasons rows will go to Rows to fix">
            {p.groups.map((g) => (
              <li key={g}>
                <Badge variant="outline">{g}</Badge>
              </li>
            ))}
          </ul>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <div className="flex justify-between">
          <Button variant="outline" onClick={onBack}>
            Back
          </Button>
          <Button onClick={() => onImport(mustType ? Number(typed) : null)} disabled={stale || starting || (mustType && Number(typed) !== p.typed_count)}>
            {p.button}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
