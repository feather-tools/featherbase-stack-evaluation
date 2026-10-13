import { useState } from "react";
import { importRoute } from "@/router";
import { ColumnsStep } from "./ColumnsStep";
import { DestinationStep } from "./DestinationStep";
import { FileStep } from "./FileStep";
import { HeaderStep } from "./HeaderStep";
import { PreviewStep } from "./PreviewStep";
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
          stale={reviewQuery.isFetching}
          starting={false}
          error={null}
          onBack={() => setStep("columns")}
          onImport={() => undefined}
        />
      )}
    </div>
  );
}
