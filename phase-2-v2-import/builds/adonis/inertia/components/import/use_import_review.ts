import { useCallback, useEffect, useRef, useState } from 'react'
import { client } from '~/client'
import { browserSettings } from '~/lib/viewer'
import { latestReplies } from '@shared/latest_reply'
import type { ImportDraft, Review, ReviewStep } from '@shared/review'

/**
 * The wizard's state: the draft (only my choices) and the latest Review.
 * Every change sends the whole draft with a new revision; the previous
 * request is cancelled and any reply older than the latest revision is
 * dropped [R6], so a late reply can never undo a newer choice.
 */
export function useImportReview(moduleId: number) {
  const draftRef = useRef<ImportDraft | null>(null)
  const stepRef = useRef<ReviewStep>('file')
  const revisions = useRef(latestReplies())
  const inFlight = useRef<AbortController | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [draft, setDraft] = useState<ImportDraft | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const [step, setStepState] = useState<ReviewStep>('file')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const send = useCallback(async () => {
    const current = draftRef.current
    if (!current) return
    const sent = revisions.current.next()
    inFlight.current?.abort()
    const controller = new AbortController()
    inFlight.current = controller
    setLoading(true)
    try {
      const next = (await client.request('imports.review', {
        body: { step: stepRef.current, draft: { ...current, revision: sent } },
        signal: controller.signal,
      } as any)) as unknown as Review
      if (!revisions.current.isLatest(next.revision)) return
      setReview(next)
      setError(null)
      setLoading(false)
    } catch (e: any) {
      if (controller.signal.aborted || !revisions.current.isLatest(sent)) return
      setError((await messageOf(e)) ?? 'The review could not be loaded. Try again.')
      setLoading(false)
    }
  }, [])

  /** Change the draft; `debounce` for typing, so each keystroke doesn't send. */
  const update = useCallback(
    (change: (d: ImportDraft) => ImportDraft, options: { debounce?: boolean } = {}) => {
      if (!draftRef.current) return
      draftRef.current = change(draftRef.current)
      setDraft(draftRef.current)
      if (timer.current) clearTimeout(timer.current)
      if (options.debounce) timer.current = setTimeout(send, 250)
      else void send()
    },
    [send]
  )

  const start = useCallback(
    (uploadId: string, destination?: ImportDraft['destination']) => {
      draftRef.current = {
        uploadId,
        revision: 0,
        moduleId,
        browser: browserSettings(),
        ...(destination ? { destination } : {}),
      }
      setDraft(draftRef.current)
      stepRef.current = 'header'
      setStepState('header')
      void send()
    },
    [moduleId, send]
  )

  const goTo = useCallback(
    (next: ReviewStep) => {
      stepRef.current = next
      setStepState(next)
      void send()
    },
    [send]
  )

  useEffect(() => () => inFlight.current?.abort(), [])

  return { draft, review, step, loading, error, setError, start, update, goTo, draftRef }
}

/** The server's message for a failed request: an exception's message or the first validation error. */
export async function messageOf(error: any): Promise<string | null> {
  const body = error?.response ?? (await error?.response?.json?.().catch(() => null))
  if (body?.errors?.[0]?.message) return body.errors[0].message
  if (body?.message) return body.message
  return null
}
