import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { Choices, Review } from "./types";

export function SheetStep({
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
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Which sheet?</h2>
        </CardTitle>
        <CardDescription>
          {review.file_name}. The first visible sheet with data under a header is chosen. Choose another if you need to.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <RadioGroup
          value={review.sheet}
          aria-label="Sheet"
          onValueChange={(sheet) => onChange({ ...choices, sheet, header_row: null, no_header: false })}
        >
          {review.sheets.map((s) => (
            <div key={s.name} className="flex items-center gap-3 rounded-md border p-3">
              <RadioGroupItem value={s.name} id={`sheet-${s.name}`} />
              <Label htmlFor={`sheet-${s.name}`} className="flex flex-1 items-center gap-2">
                <span className="font-medium">{s.name}</span>
                {s.hidden && <Badge variant="outline">hidden</Badge>}
                <span className="ml-auto text-sm text-muted-foreground">
                  {s.rows.toLocaleString("en-IN")} {s.rows === 1 ? "row" : "rows"}
                </span>
              </Label>
            </div>
          ))}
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
