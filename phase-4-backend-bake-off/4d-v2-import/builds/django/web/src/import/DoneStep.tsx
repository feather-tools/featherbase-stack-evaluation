import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { $api, fetchClient, messageOf } from "@/api/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Review } from "./types";

const RUNNING = new Set(["queued", "importing"]);

/** After Import: the line's status, polled while it runs. Closing the page
 * changes nothing; the import carries on and its line is in the history. */
export function DoneStep({ importId, onImportInto }: { importId: number; onImportInto?: (review: Review) => void }) {
  const [intoError, setIntoError] = useState<string | null>(null);
  const line = $api.useQuery(
    "get",
    "/api/imports/{import_id}",
    { params: { path: { import_id: importId } } },
    { refetchInterval: (q) => (q.state.data && !RUNNING.has(q.state.data.status) ? false : 1000) },
  );
  const runAgain = $api.useMutation("post", "/api/imports/{import_id}/run-again", {
    onSuccess: () => void line.refetch(),
  });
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
        {l.changed_since_preview && <p>{l.changed_since_preview}</p>}
        {l.rows_to_fix && (
          <div>
            <Link
              className="text-sm underline underline-offset-4"
              to="/tables/$tableId"
              params={{ tableId: String(l.rows_to_fix.table_id) }}
              search={{ tab: "fix", source: l.rows_to_fix.import_id }}
            >
              See the {l.rows_to_fix.count.toLocaleString("en-IN")} {l.rows_to_fix.count === 1 ? "row" : "rows"} in Rows to fix
            </Link>
          </div>
        )}
        {l.stopped_because && (
          <Alert variant="destructive">
            <AlertDescription>{l.stopped_because}</AlertDescription>
          </Alert>
        )}
        {l.import_into && onImportInto && (
          <div>
            <Button
              variant="outline"
              onClick={async () => {
                const { data, error } = await fetchClient.POST("/api/imports/{import_id}/import-into", {
                  params: { path: { import_id: importId } },
                });
                if (error) setIntoError(messageOf(error));
                else onImportInto(data as Review);
              }}
            >
              Import into {l.import_into.name}
            </Button>
            {intoError && <p role="alert">{intoError}</p>}
          </div>
        )}
        {l.can_run_again && (
          <div>
            <Button
              disabled={runAgain.isPending}
              onClick={() => runAgain.mutate({ params: { path: { import_id: importId } } })}
            >
              Run again
            </Button>
          </div>
        )}
        {runAgain.error && (
          <Alert variant="destructive">
            <AlertDescription>{messageOf(runAgain.error)}</AlertDescription>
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
