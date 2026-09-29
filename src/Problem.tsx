import type { Problem } from "./saves.ts";
import { secondary } from "./styles.ts";

export function ProblemMessage({ problem, className = "" }: { problem?: Problem; className?: string }) {
  if (!problem) return null;
  return (
    <div role="alert" className={`flex flex-wrap items-center gap-2 text-sm text-red-700 ${className}`}>
      <span>{problem.message}</span>
      {problem.retry && (
        <button type="button" className={secondary} onClick={problem.retry}>
          Retry
        </button>
      )}
    </div>
  );
}

