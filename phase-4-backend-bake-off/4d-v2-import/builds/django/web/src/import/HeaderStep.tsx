import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { Choices, Review } from "./types";

export function HeaderStep({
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
  const header = review.header_row;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Which row holds the column names?</h2>
        </CardTitle>
        <CardDescription>
          {review.file_name} · {review.sheet}. The first row with at least two filled cells is chosen. Click another row to use it instead.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex items-center gap-2">
          <Checkbox
            id="no-header"
            checked={!!choices.no_header}
            onCheckedChange={(v) => onChange({ ...choices, no_header: v === true, header_row: null })}
          />
          <Label htmlFor="no-header">My file has no header row</Label>
        </div>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm" aria-label="The first 10 rows">
            <tbody>
              {review.first_rows.map((r) => (
                <tr
                  key={r.number}
                  aria-selected={r.number === header}
                  onClick={() => onChange({ ...choices, header_row: r.number, no_header: false })}
                  className={cn(
                    "cursor-pointer border-b last:border-0 hover:bg-muted/60",
                    r.number === header && "bg-primary/10 font-medium",
                    header !== null && r.number < (header ?? 0) && "text-muted-foreground line-through",
                  )}
                >
                  <th scope="row" className="w-12 bg-muted/40 px-2 py-1 text-right font-normal text-muted-foreground">
                    {r.number}
                  </th>
                  {r.cells.map((c, i) => (
                    <td key={i} className="max-w-48 truncate px-2 py-1">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-muted-foreground">
          {header === null
            ? "Columns will be named Column 1, Column 2…; row 1 is imported as data."
            : `Row ${header} is the header; the ${review.data_rows.toLocaleString("en-IN")} rows below it are the data.`}
        </p>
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
