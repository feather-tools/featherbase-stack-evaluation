import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Choices, Review } from "./types";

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
  const [name, setName] = useState(dest.name);
  useEffect(() => setName(dest.name), [dest.name]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Where should the rows go?</h2>
        </CardTitle>
        <CardDescription>A destination is chosen for you. Change it if you need to.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <RadioGroup value={dest.kind} aria-label="Destination">
          <div className="flex items-start gap-3 rounded-md border p-4">
            <RadioGroupItem value="new" id="dest-new" aria-label="A new table" />
            <div className="grid flex-1 gap-3">
              <Label htmlFor="dest-new" className="font-medium">
                A new table
              </Label>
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
                <Select
                  value={String(dest.module.id)}
                  onValueChange={(v) => onChange({ ...choices, module_id: Number(v) })}
                >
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
            </div>
          </div>
        </RadioGroup>
        <div className="flex justify-between">
          <Button variant="outline" onClick={onBack}>
            Back
          </Button>
          <Button onClick={onNext}>Next</Button>
        </div>
      </CardContent>
    </Card>
  );
}
