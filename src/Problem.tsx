import { errorId, type Feedback, type Where } from "./saves.ts";
import { secondary } from "./styles.ts";

// The error for this place, if the current feedback is one. `role="alert"`
// is announced once, when it appears.
export function ErrorAt({ feedback, where, className = "" }: { feedback?: Feedback; where: Where; className?: string }) {
  if (feedback?.kind !== "error" || feedback.where !== where) return null;
  return (
    <div id={errorId(where)} role="alert" className={`flex flex-wrap items-center gap-2 text-sm text-red-700 ${className}`}>
      <span>{feedback.message}</span>
      {feedback.retry && (
        <button type="button" className={secondary} onClick={feedback.retry}>
          Retry
        </button>
      )}
    </div>
  );
}

// "Saving…" / "Saved." under the header. The live region is always in the
// page (regions added on the fly often aren't announced); its text changes.
export function SaveStatus({ feedback }: { feedback?: Feedback }) {
  const text = feedback?.kind === "saving" ? "Saving…" : feedback?.kind === "saved" ? "Saved." : "";
  return (
    <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm text-gray-600">
      {text}
    </p>
  );
}
