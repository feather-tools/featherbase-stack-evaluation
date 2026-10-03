import { useQuery } from "@tanstack/react-query";
import { get } from "@/api/client";
import type { ImportLineView } from "@/bindings/ImportLineView";
import { ImportLines } from "@/components/imports/ImportLines";
import { browserTimeZone } from "@/lib/browser";

/** The app's Imports page, for admins: every import, kept forever. */
export function ImportsPage() {
  const lines = useQuery({ queryKey: ["imports"], queryFn: () => get<ImportLineView[]>(`/api/imports?tz=${encodeURIComponent(browserTimeZone())}`) });
  if (lines.isError) return <p className="text-destructive">{(lines.error as Error).message}</p>;
  if (!lines.data) return <p className="text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Imports</h1>
      <ImportLines lines={lines.data} showTable />
    </div>
  );
}
