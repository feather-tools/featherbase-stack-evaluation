import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'

/**
 * The page's one status line (change 05): "Saving…" while a change is on
 * its way, "Saved" when it's done, or what happened ("Moved 2 tasks to
 * My tasks", change 06). Any newer change replaces it and a failure clears
 * it, so it only ever describes what is happening now.
 *
 * A failure of a change made away from its task (dropping a task on the
 * sidebar, moving several) has no field to sit next to; it is shown once,
 * as an alert, under the status line.
 */
type Status = { text: string; failed: boolean } | null

type Feedback = {
  saving: () => void
  saved: () => void
  /** What happened, instead of "Saved". */
  say: (text: string) => void
  /** A failure that has no field of its own. */
  fail: (text: string) => void
  clear: () => void
}

const FeedbackContext = createContext<Feedback>({
  saving() {},
  saved() {},
  say() {},
  fail() {},
  clear() {},
})

const StatusContext = createContext<Status>(null)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(null)
  const feedback = useMemo<Feedback>(
    () => ({
      saving: () => setStatus({ text: 'Saving…', failed: false }),
      saved: () => setStatus({ text: 'Saved', failed: false }),
      say: (text) => setStatus({ text, failed: false }),
      fail: (text) => setStatus({ text, failed: true }),
      clear: () => setStatus(null),
    }),
    []
  )

  return (
    <FeedbackContext.Provider value={feedback}>
      <StatusContext.Provider value={status}>{children}</StatusContext.Provider>
    </FeedbackContext.Provider>
  )
}

export function useFeedback() {
  return useContext(FeedbackContext)
}

/**
 * The status line itself. It is always in the page (empty when there is
 * nothing to say) so screen readers announce each change of it once; only
 * the text inside is replaced, which fades in.
 */
export function FeedbackStatus() {
  const status = useContext(StatusContext)
  const text = status && !status.failed ? status.text : ''
  return (
    <div className="min-h-5 text-sm [overflow-wrap:anywhere]">
      <p className="text-muted-foreground" role="status">
        <span key={text} className="animate-in fade-in duration-200">
          {text}
        </span>
      </p>
      {status?.failed && (
        <p className="text-destructive" role="alert">
          {status.text}
        </p>
      )}
    </div>
  )
}
