import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'

/**
 * The page's one status line (change 05): "Saving…" while a change is on
 * its way, "Saved" when it's done. Any newer change replaces it and a
 * failure clears it, so it only ever describes what is happening now.
 * Errors are shown next to what they are about, not here.
 */
type Status = 'saving' | 'saved' | null

type Feedback = {
  saving: () => void
  saved: () => void
  clear: () => void
}

const FeedbackContext = createContext<Feedback>({ saving() {}, saved() {}, clear() {} })

const StatusContext = createContext<Status>(null)

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>(null)
  const feedback = useMemo<Feedback>(
    () => ({
      saving: () => setStatus('saving'),
      saved: () => setStatus('saved'),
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
 * nothing to say) so screen readers announce each change of it once.
 */
export function FeedbackStatus() {
  const status = useContext(StatusContext)
  return (
    <p className="feedback" role="status">
      {status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : ''}
    </p>
  )
}
