import { useState } from "react";
import { importRoute } from "@/router";
import { FileStep } from "./FileStep";
import type { Review, Step } from "./types";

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
  const [review, setReview] = useState<Review | null>(null);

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
            setReview(r);
            setStep(r.first_step as Step);
          }}
        />
      )}
      {step === "header_row" && review && (
        <section aria-label="Header row">
          <h2 className="text-xl font-semibold">Which row holds the column names?</h2>
          <p className="text-muted-foreground">{review.file_name} · {review.sheet}</p>
        </section>
      )}
    </div>
  );
}
