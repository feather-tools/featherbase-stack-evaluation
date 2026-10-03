import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get } from "@/api/client";
import type { ImportChoices } from "@/bindings/ImportChoices";
import type { TableRefView } from "@/bindings/TableRefView";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { useReview } from "./useReview";
import { Blocking, Nav } from "./Nav";

function TableOption({ t, chosen, onChoose }: { t: TableRefView; chosen: boolean; onChoose: () => void }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded border p-2 text-sm ${chosen ? "border-primary bg-primary/5" : ""}`}>
      <input type="radio" name="destination" checked={chosen} onChange={onChoose} />
      <span className="font-medium">{t.name}</span>
      <span className="text-muted-foreground">{t.module}</span>
      {t.matching && <span className="text-xs text-muted-foreground">{t.matching}</span>}
    </label>
  );
}

export function DestinationStep({ review, change, onBack, onNext }: { review: ReturnType<typeof useReview>; change: (p: Partial<ImportChoices>) => void; onBack: () => void; onNext: () => void }) {
  const r = review.data;
  const [name, setName] = useState(r?.destination.table_name ?? "");
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (r) setName(r.destination.table_name);
  }, [r?.destination.table_name]); // eslint-disable-line react-hooks/exhaustive-deps
  const found = useQuery({
    queryKey: ["table-search", search],
    queryFn: () => get<TableRefView[]>(`/api/tables?search=${encodeURIComponent(search)}`),
    enabled: search.trim().length > 0,
  });
  if (!r) return <p className="text-muted-foreground">Loading…</p>;
  const d = r.destination;
  const isNew = d.kind === "new";
  const edited = isNew && name.trim() !== d.table_name;
  // A typed name is applied on Enter, on leaving the field, or on Next.
  const apply = () => {
    if (edited) change({ table_name: name.trim() });
  };
  const chooseExisting = (id: number) => change({ destination: { kind: "existing", table_id: id } });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Where should the rows go?</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {!d.new_offered && <p className="text-sm text-muted-foreground">You can't create tables in {d.module.name}; choose a table you can add to or edit.</p>}
        <div className={`rounded border p-3 ${isNew ? "border-primary bg-primary/5" : ""} ${d.new_offered ? "" : "hidden"}`}>
          <label className="flex cursor-pointer items-center gap-2 font-medium">
            <input type="radio" name="destination" checked={isNew} onChange={() => change({ destination: { kind: "new" } })} />
            A new table
          </label>
          {isNew && (
            <>
              <div className="mt-2 flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <Label htmlFor="tname">Name</Label>
                  <Input id="tname" value={name} onChange={(e) => setName(e.target.value)} onBlur={apply} onKeyDown={(e) => e.key === "Enter" && apply()} />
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
              {d.name_problem && !edited ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-destructive">{d.name_problem}</span>
                  {d.existing_offer && (
                    <Button variant="outline" size="sm" onClick={() => chooseExisting(d.existing_offer!.id)}>
                      Import into {d.existing_offer.name}
                    </Button>
                  )}
                </div>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  {d.table_name_chosen_by_you || edited ? `In ${d.module.name}.` : `Named from the file; in ${d.module.name}.`}
                </p>
              )}
            </>
          )}
        </div>
        <div className="space-y-2 rounded border p-3">
          <div className="font-medium">An existing table</div>
          {d.candidates.length > 0 ? (
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Best matches:</p>
              {d.candidates.map((t) => (
                <TableOption key={t.id} t={t} chosen={d.table?.id === t.id} onChoose={() => chooseExisting(t.id)} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No table matches half of the file's columns.</p>
          )}
          <Input aria-label="Search tables" placeholder="Search all tables" value={search} onChange={(e) => setSearch(e.target.value)} />
          {found.data?.map((t) => (
            <TableOption key={t.id} t={t} chosen={d.table?.id === t.id} onChoose={() => chooseExisting(t.id)} />
          ))}
        </div>
        {!isNew && <Blocking messages={r.blocking} />}
        <Nav
          onBack={onBack}
          onNext={() => {
            apply();
            onNext();
          }}
          nextDisabled={!edited && (!review.settled || (isNew && !!d.name_problem))}
        />
      </CardContent>
    </Card>
  );
}
