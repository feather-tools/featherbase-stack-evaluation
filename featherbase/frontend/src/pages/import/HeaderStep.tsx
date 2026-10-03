import type { HeaderChoice } from "@/bindings/HeaderChoice";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { useReview } from "./useReview";
import { Nav } from "./Nav";

export function HeaderStep({ review, onChoose, onBack, onNext }: { review: ReturnType<typeof useReview>; onChoose: (h: HeaderChoice) => void; onBack: () => void; onNext: () => void }) {
  const r = review.data;
  if (review.isError) return <p className="text-destructive">{(review.error as Error).message}</p>;
  if (!r) return <p className="text-muted-foreground">Reading the sheet…</p>;
  const header = r.header_row;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Which row holds the column names?</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {header === undefined
            ? "Columns will be named Column 1, Column 2…; row 1 is imported as data."
            : r.header_chosen_by_you
              ? `Row ${header} is the header, as you chose. Click another row to use it instead.`
              : `Row ${header} is the first row with at least two filled cells. Click another row to use it instead.`}
        </p>
        <div className="flex items-center gap-2">
          <Checkbox id="noheader" checked={header === undefined} onCheckedChange={(v) => onChoose(v ? { kind: "no_header" } : { kind: "row", row: 1 })} />
          <Label htmlFor="noheader">My file has no header row</Label>
        </div>
        <div className="overflow-x-auto rounded border">
          <table className="w-full text-sm">
            <tbody>
              {r.first_rows.map((row) => {
                const cls = row.number === header ? "bg-primary/10 font-semibold" : header && row.number < header ? "text-muted-foreground line-through" : "";
                return (
                  <tr key={row.number} className={`cursor-pointer border-b hover:bg-muted/50 ${cls}`} onClick={() => onChoose({ kind: "row", row: row.number })}>
                    <td className="w-10 border-r px-2 py-1 text-right text-xs text-muted-foreground">{row.number}</td>
                    {row.cells.map((c, i) => (
                      <td key={i} className="max-w-48 truncate px-2 py-1">
                        {c}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-muted-foreground">The first 10 rows. {r.preview.left_out}</p>
        <Nav onBack={onBack} onNext={onNext} nextDisabled={!review.settled} />
      </CardContent>
    </Card>
  );
}
