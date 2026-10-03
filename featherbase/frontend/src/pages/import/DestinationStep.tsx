import type { ImportChoices } from "@/bindings/ImportChoices";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { useReview } from "./useReview";
import { Nav } from "./Nav";

export function DestinationStep({ review, change, onBack, onNext }: { review: ReturnType<typeof useReview>; change: (p: Partial<ImportChoices>) => void; onBack: () => void; onNext: () => void }) {
  const r = review.data;
  if (!r) return <p className="text-muted-foreground">Loading…</p>;
  const d = r.destination;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Where should the rows go?</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="rounded border border-primary bg-primary/5 p-3">
          <div className="font-medium">A new table</div>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="tname">Name</Label>
              <Input id="tname" defaultValue={d.table_name} onBlur={(e) => change({ table_name: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="module">Module</Label>
              <select id="module" className="h-9 rounded-md border bg-transparent px-2 text-sm" value={d.module.id} onChange={(e) => change({ module_id: Number(e.target.value) })}>
                {d.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {d.name_problem ? (
            <p className="mt-2 text-sm text-destructive">{d.name_problem}</p>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">Named from the file; in {d.module.name}.</p>
          )}
        </div>
        <Nav onBack={onBack} onNext={onNext} nextDisabled={!review.settled || !!d.name_problem} />
      </CardContent>
    </Card>
  );
}
