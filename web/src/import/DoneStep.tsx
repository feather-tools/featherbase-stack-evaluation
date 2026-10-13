import { Link } from "@tanstack/react-router";
import { $api } from "@/api/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const RUNNING = new Set(["queued", "importing"]);

/** After Import: the line's status, polled while it runs. Closing the page
 * changes nothing; the import carries on and its line is in the history. */
export function DoneStep({ importId }: { importId: number }) {
  const line = $api.useQuery(
    "get",
    "/api/imports/{import_id}",
    { params: { path: { import_id: importId } } },
    { refetchInterval: (q) => (q.state.data && !RUNNING.has(q.state.data.status) ? false : 1000) },
  );
  if (line.isPending) return <p className="text-muted-foreground">Starting…</p>;
  if (line.error) return <p role="alert">Couldn't load the import.</p>;
  const l = line.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{RUNNING.has(l.status) ? "Importing" : l.status === "done" ? "Imported" : l.status_label}</h2>
        </CardTitle>
        <CardDescription>
          {l.file_name} into {l.table_name}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex items-center gap-3">
          <Badge variant={l.status === "interrupted" ? "destructive" : "secondary"}>{l.status_label}</Badge>
          {l.progress && <span>{l.progress}</span>}
        </div>
        {l.status === "done" && <p className="text-lg font-medium">{l.summary}</p>}
        {l.stopped_because && (
          <Alert variant="destructive">
            <AlertDescription>{l.stopped_because}</AlertDescription>
          </Alert>
        )}
        {l.table && l.status === "done" && (
          <div>
            <Button asChild>
              <Link to="/tables/$tableId" params={{ tableId: String(l.table.id) }}>
                Open table
              </Link>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
