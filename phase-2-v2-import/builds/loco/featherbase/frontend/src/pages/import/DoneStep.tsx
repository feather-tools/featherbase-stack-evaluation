import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { get } from "@/api/client";
import type { ImportLineView } from "@/bindings/ImportLineView";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { browserTimeZone } from "@/lib/browser";
import { LineActions } from "@/components/imports/LineActions";

export function DoneStep({ lineId }: { lineId: number }) {
  const qc = useQueryClient();
  const line = useQuery({
    queryKey: ["import", lineId],
    queryFn: () => get<ImportLineView>(`/api/imports/${lineId}?tz=${encodeURIComponent(browserTimeZone())}`),
    // Keep asking until the line is finished and Run again agrees with it.
    refetchInterval: (q) => {
      const l = q.state.data;
      return l?.finished && (l.status === "interrupted") === l.can_run_again ? false : 700;
    },
  });
  const l = line.data;
  useEffect(() => {
    if (l?.finished) void qc.invalidateQueries({ queryKey: ["modules"] });
  }, [l?.finished, qc]);
  if (!l) return <p className="text-muted-foreground">Starting…</p>;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{l.file_name} → {l.table_name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!l.finished && <p data-testid="progress">{l.progress_text ?? "Importing…"}</p>}
        {l.status === "done" && (
          <>
            <p className="text-lg font-medium" data-testid="summary">
              {l.summary}
            </p>
            {l.table_id !== undefined && (
              <div className="flex gap-2">
                <Button asChild>
                  <Link to={`/tables/${l.table_id}`}>Open table</Link>
                </Button>
                {l.sent_to_fix > 0 && (
                  <Button asChild variant="outline">
                    <Link to={`/tables/${l.table_id}?tab=fix&import=${l.id}`}>{l.sent_to_fix.toLocaleString("en")} sent to Rows to fix</Link>
                  </Button>
                )}
              </div>
            )}
          </>
        )}
        {l.more_to_fix_text && <p className="text-sm text-amber-700">{l.more_to_fix_text}</p>}
        {l.status === "interrupted" && (
          <div className="space-y-2">
            <p className="font-medium text-destructive">Interrupted</p>
            <p className="text-sm">{l.stopped_because}</p>
            <LineActions line={l} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
