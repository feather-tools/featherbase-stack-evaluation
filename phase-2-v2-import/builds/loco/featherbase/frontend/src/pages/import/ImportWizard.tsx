import { useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import type { ImportChoices } from "@/bindings/ImportChoices";
import type { UploadView } from "@/bindings/UploadView";
import type { ColumnChoice } from "@/bindings/ColumnChoice";
import { FileStep } from "./FileStep";
import { SheetStep } from "./SheetStep";
import { HeaderStep } from "./HeaderStep";
import { DestinationStep } from "./DestinationStep";
import { ColumnsStep } from "./ColumnsStep";
import { PreviewStep } from "./PreviewStep";
import { DoneStep } from "./DoneStep";
import { useReview } from "./useReview";

export type Step = "file" | "sheet" | "header" | "destination" | "columns" | "preview" | "done";
const TITLES: [Step, string][] = [
  ["file", "File"],
  ["header", "Header row"],
  ["destination", "Destination"],
  ["columns", "Columns"],
  ["preview", "Preview"],
  ["done", "Done"],
];

export function ImportWizard() {
  const [params] = useSearchParams();
  const moduleId = params.get("module") ? Number(params.get("module")) : undefined;
  // "Import into <table>" arrives with the file uploaded again and the table chosen.
  const arrived = useLocation().state as { upload?: UploadView; table?: number } | null;
  const [step, setStep] = useState<Step>(arrived?.upload ? "header" : "file");
  const [upload, setUpload] = useState<UploadView | undefined>(arrived?.upload);
  const [choices, setChoices] = useState<ImportChoices>({
    module_id: moduleId,
    columns: [],
    sheet: arrived?.upload?.chosen_sheet ?? undefined,
    destination: arrived?.table ? { kind: "existing", table_id: arrived.table } : undefined,
  });
  const [lineId, setLineId] = useState<number>();
  const review = useReview(step === "file" || step === "done" ? undefined : upload?.id, choices);

  const change = (patch: Partial<ImportChoices>) => setChoices((c) => ({ ...c, ...patch }));
  const changeColumn = (position: number, patch: Partial<ColumnChoice>) =>
    setChoices((c) => {
      const others = c.columns.filter((x) => x.position !== position);
      const current = c.columns.find((x) => x.position === position) ?? { position };
      return { ...c, columns: [...others, { ...current, ...patch }] };
    });

  const shown = step === "sheet" ? "file" : step;
  return (
    <div className="max-w-6xl space-y-6">
      <ol className="flex flex-wrap gap-2 text-sm">
        {TITLES.map(([s, title], i) => (
          <li
            key={s}
            className={`rounded-full border px-3 py-1 ${s === shown ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground"}`}
          >
            {i + 1} · {title}
          </li>
        ))}
      </ol>

      {step === "file" && (
        <FileStep
          onUploaded={(u) => {
            setUpload(u);
            setChoices({ module_id: moduleId, columns: [], sheet: u.chosen_sheet ?? undefined });
            setStep(u.sheets.length === 1 ? "header" : "sheet");
          }}
        />
      )}
      {step === "sheet" && upload && (
        <SheetStep
          upload={upload}
          sheet={choices.sheet ?? upload.chosen_sheet ?? undefined}
          onChoose={(sheet) => change({ sheet, header: undefined, columns: [] })}
          onNext={() => setStep("header")}
        />
      )}
      {step === "header" && (
        <HeaderStep review={review} onChoose={(header) => change({ header, columns: [] })} onBack={() => setStep(upload && upload.sheets.length > 1 ? "sheet" : "file")} onNext={() => setStep("destination")} />
      )}
      {step === "destination" && (
        <DestinationStep review={review} change={change} onBack={() => setStep("header")} onNext={() => setStep("columns")} />
      )}
      {step === "columns" && (
        <ColumnsStep review={review} changeColumn={changeColumn} change={change} onBack={() => setStep("destination")} onNext={() => setStep("preview")} />
      )}
      {step === "preview" && upload && (
        <PreviewStep
          review={review}
          uploadId={upload.id}
          choices={choices}
          onBack={() => setStep("columns")}
          onStarted={(id) => {
            setLineId(id);
            setStep("done");
          }}
        />
      )}
      {step === "done" && lineId !== undefined && <DoneStep lineId={lineId} />}
    </div>
  );
}
