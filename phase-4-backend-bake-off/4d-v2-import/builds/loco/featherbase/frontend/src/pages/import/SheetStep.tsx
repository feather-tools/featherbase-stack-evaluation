import type { UploadView } from "@/bindings/UploadView";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Nav } from "./Nav";

export function SheetStep({ upload, sheet, onChoose, onNext }: { upload: UploadView; sheet?: string; onChoose: (s: string) => void; onNext: () => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{upload.file_name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-sm text-muted-foreground">The first visible sheet with data is chosen. Choose another if you need to.</p>
        {upload.sheets.map((s) => (
          <label key={s.name} className={`flex items-center gap-3 rounded border p-3 ${s.name === sheet ? "border-primary bg-primary/5" : ""}`}>
            <input type="radio" name="sheet" checked={s.name === sheet} onChange={() => onChoose(s.name)} />
            <span className="font-medium">{s.name}</span>
            {s.hidden && <Badge variant="secondary">hidden</Badge>}
            {s.name === upload.chosen_sheet && <span className="text-xs text-muted-foreground">chosen for you</span>}
          </label>
        ))}
        <Nav onNext={onNext} nextDisabled={!sheet} />
      </CardContent>
    </Card>
  );
}
