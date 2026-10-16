import { useEffect, useState } from "react";
import { $api } from "@/api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Choices, Review } from "./types";

type TableRef = NonNullable<Review["destination"]["table"]>;

export function DestinationStep({
  review,
  choices,
  onChange,
  onNext,
  onBack,
}: {
  review: Review;
  choices: Choices;
  onChange: (c: Choices) => void;
  onNext: () => void;
  onBack: () => void;
}) {
  const dest = review.destination;
  const [name, setName] = useState(dest.kind === "new" ? dest.name : "");
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (dest.kind === "new") setName(dest.name);
  }, [dest.kind, dest.name]);
  const found = $api.useQuery("get", "/api/destinations", { params: { query: { q: query } } }, { enabled: query.trim().length > 0 });
  const tables: TableRef[] = query.trim() ? (found.data ?? []) : review.alternatives;

  const chooseNew = () => onChange({ ...choices, destination: "new", table_id: null });
  const chooseTable = (id: number) => onChange({ ...choices, destination: "existing", table_id: id });

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Where should the rows go?</h2>
        </CardTitle>
        <CardDescription>A destination is chosen for you. Change it if you need to.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <RadioGroup
          value={dest.kind === "existing" && dest.table ? `table-${dest.table.id}` : "new"}
          onValueChange={(v) => (v === "new" ? chooseNew() : chooseTable(Number(v.slice(6))))}
          aria-label="Destination"
        >
          {/* "A new table" only where I can create tables (Who can import, "Can't create tables"). */}
          {review.new_table_modules.length > 0 && (
          <div className="flex items-start gap-3 rounded-md border p-4">
            <RadioGroupItem value="new" id="dest-new" aria-label="A new table" />
            <div className="grid flex-1 gap-3">
              <Label htmlFor="dest-new" className="font-medium">
                A new table
              </Label>
              {dest.kind === "new" && (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label="Table name"
                      className="w-64"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      onBlur={() => name !== dest.name && onChange({ ...choices, new_table_name: name })}
                      onKeyDown={(e) => e.key === "Enter" && onChange({ ...choices, new_table_name: name })}
                    />
                    <span className="text-sm">in</span>
                    <Select value={String(dest.module.id)} onValueChange={(v) => onChange({ ...choices, module_id: Number(v) })}>
                      <SelectTrigger className="w-48" aria-label="Module">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {review.new_table_modules.map((m) => (
                          <SelectItem key={m.id} value={String(m.id)}>
                            {m.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    The new table “{dest.name}” will be in {dest.module.name}.
                  </p>
                  {dest.import_into && (
                    <div>
                      <Button variant="outline" size="sm" onClick={() => chooseTable(dest.import_into!.id)}>
                        Import into {dest.import_into.name}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
          )}
          <div className="grid gap-3 rounded-md border p-4">
            <span className="font-medium">An existing table</span>
            <Input aria-label="Search tables" placeholder="Search tables" value={query} onChange={(e) => setQuery(e.target.value)} className="w-64" />
            {tables.length === 0 && (
              <p className="text-sm text-muted-foreground">{query.trim() ? "No table you can import into matches." : "No table matches the file's columns."}</p>
            )}
            {tables.map((t) => (
              <div key={t.id} className="flex items-center gap-3">
                <RadioGroupItem value={`table-${t.id}`} id={`dest-${t.id}`} aria-label={`${t.name} in ${t.module}`} />
                <Label htmlFor={`dest-${t.id}`}>
                  {t.name} <span className="text-muted-foreground">in {t.module}</span>
                </Label>
              </div>
            ))}
          </div>
        </RadioGroup>
        <div className="flex justify-between">
          <Button variant="outline" onClick={onBack}>
            Back
          </Button>
          {/* "I can't continue with that name": a taken or too long name keeps me here. */}
          <Button onClick={onNext} disabled={!!review.destination_problem}>
            Next
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
