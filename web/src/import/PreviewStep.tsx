import { Alert, AlertDescription } from "@/components/ui/alert";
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
  onImport: () => void;
  onBack: () => void;
}) {
  const p = review.preview;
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
          <Button onClick={onImport} disabled={stale || starting}>
            {p.button}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
