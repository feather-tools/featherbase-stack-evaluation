import { CheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { errorId, type Feedback, type Where } from "./saves.ts";

// The error for this place, if the current feedback is one. `role="alert"`
// is announced once, when it appears.
export function ErrorAt({ feedback, where, className = "" }: { feedback?: Feedback; where: Where; className?: string }) {
  if (feedback?.kind !== "error" || feedback.where !== where) return null;
  return (
    <div id={errorId(where)} role="alert" className={`flex flex-wrap items-center gap-2 text-sm text-destructive ${className}`}>
      <span>{feedback.message}</span>
      {feedback.retry && (
        <Button type="button" variant="outline" size="sm" onClick={feedback.retry}>
          Retry
        </Button>
      )}
    </div>
  );
}

// "Saving…" / "Saved." The live region is always in the page (regions added
// on the fly often aren't announced); its text changes.
export function SaveStatus({ feedback }: { feedback?: Feedback }) {
  const saved = feedback?.kind === "saved";
  const text = feedback?.kind === "saving" ? "Saving…" : saved ? "Saved." : "";
  return (
    <p role="status" aria-live="polite" className="flex min-h-5 items-center gap-1 text-sm text-muted-foreground">
      {saved && <CheckIcon aria-hidden className="size-4 text-success motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300" />}
      {text}
    </p>
  );
}
