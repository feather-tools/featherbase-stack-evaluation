import { useState } from "react";
import { $api, messageOf } from "@/api/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { importRoute } from "@/router";
import { ColumnsStep } from "./ColumnsStep";
import { DoneStep } from "./DoneStep";
import { DestinationStep } from "./DestinationStep";
import { FileStep } from "./FileStep";
import { HeaderStep } from "./HeaderStep";
import { PreviewStep } from "./PreviewStep";
import { SheetStep } from "./SheetStep";
import type { Choices, Review, Step } from "./types";
import { useReview } from "./useReview";

const TITLES: Record<Step, string> = {
  file: "File",
  sheet: "Sheet",
  header_row: "Header row",
  destination: "Destination",
  columns: "Columns",
  preview: "Preview",
  done: "Done",
};

export function ImportWizard() {
  const { module } = importRoute.useSearch();
  const [step, setStep] = useState<Step>("file");
  const [uploaded, setUploaded] = useState<Review | null>(null);
  const [choices, setChoices] = useState<Choices>({});
  const reviewQuery = useReview(uploaded?.upload_id, choices, uploaded);
  const review = reviewQuery.data ?? uploaded;
  const [importId, setImportId] = useState<number | null>(null);
  const startImport = $api.useMutation("post", "/api/uploads/{upload_id}/import", {
    onSuccess: (started) => {
      setImportId(started.id);
      setStep("done");
    },
  });

  const steps: Step[] = ["file", ...(review?.first_step === "sheet" ? (["sheet"] as Step[]) : []), "header_row", "destination", "columns", "preview", "done"];

  return (
    <div className="grid gap-4">
      <ol className="flex flex-wrap gap-2 text-sm" aria-label="Import steps">
        {steps.map((s, i) => (
          <li
            key={s}
            aria-current={s === step ? "step" : undefined}
            className={s === step ? "rounded-full bg-primary px-3 py-1 text-primary-foreground" : "rounded-full bg-muted px-3 py-1 text-muted-foreground"}
          >
            {i + 1} · {TITLES[s]}
          </li>
        ))}
      </ol>
      {reviewQuery.error && step !== "file" && step !== "done" && (
        <Alert variant="destructive">
          <AlertDescription>{messageOf(reviewQuery.error)} The last change wasn't applied.</AlertDescription>
        </Alert>
      )}
      {/* Why Import can't be pressed: from the destination on, where it can be acted on. */}
      {review?.blocked && ["destination", "columns", "preview"].includes(step) && (
        <Alert variant="destructive">
          <AlertDescription>{review.blocked}</AlertDescription>
        </Alert>
      )}
      {step === "file" && (
        <FileStep
          moduleId={module}
          onUploaded={(r) => {
            setUploaded(r);
            setChoices({});
            setStep(r.first_step as Step);
          }}
        />
      )}
      {step === "sheet" && review && (
        <SheetStep
          review={review}
          choices={choices}
          onChange={setChoices}
          onBack={() => setStep("file")}
          onNext={() => setStep("header_row")}
        />
      )}
      {step === "header_row" && review && (
        <HeaderStep
          review={review}
          choices={choices}
          onChange={setChoices}
          onBack={() => setStep(review.first_step === "sheet" ? "sheet" : "file")}
          onNext={() => setStep("destination")}
        />
      )}
      {step === "destination" && review && (
        <DestinationStep
          review={review}
          choices={choices}
          onChange={setChoices}
          onBack={() => setStep("header_row")}
          onNext={() => setStep("columns")}
        />
      )}
      {step === "columns" && review && (
        <ColumnsStep
          review={review}
          choices={choices}
          onChange={setChoices}
          onBack={() => setStep("destination")}
          onNext={() => setStep("preview")}
        />
      )}
      {step === "preview" && review && (
        <PreviewStep
          review={review}
          // Import only what was previewed for exactly these choices.
          stale={reviewQuery.isFetching || reviewQuery.isPlaceholderData || reviewQuery.isError || !!review.blocked}
          starting={startImport.isPending}
          error={startImport.error ? messageOf(startImport.error) : null}
          onBack={() => setStep("columns")}
          onImport={(typedCount) =>
            startImport.mutate({
              params: { path: { upload_id: review.upload_id } },
              body: { choices, snapshot: review.preview.snapshot, typed_count: typedCount },
            })
          }
        />
      )}
      {step === "done" && importId !== null && (
        <DoneStep
          importId={importId}
          onImportInto={(r) => {
            // The same file again, into the table that took the name.
            setUploaded(r);
            setChoices({ destination: "existing", table_id: r.destination.table?.id ?? null });
            setImportId(null);
            setStep("destination");
          }}
        />
      )}
    </div>
  );
}
