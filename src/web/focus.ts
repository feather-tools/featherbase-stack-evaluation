import { useEffect, useRef } from 'react'

// Focus lands somewhere useful after an action, even when the control that was
// used disappears (a closed editor, a deleted row). Call the returned function
// with a CSS selector before the state change; the element is focused once
// React has rendered it.
export const useFocusAfterRender = () => {
	const pending = useRef<string[] | null>(null)
	useEffect(() => {
		if (!pending.current) return
		// The first selector that finds an enabled, visible element wins.
		const element = pending.current
			.map((selector) => document.querySelector<HTMLElement>(selector))
			.find((found) => found && !(found as HTMLButtonElement).disabled && found.getClientRects().length > 0)
		pending.current = null
		element?.focus()
	})
	return (selector: string | string[]) => {
		pending.current = Array.isArray(selector) ? selector : [selector]
	}
}

// Ids tying a field to the message about it.
export const errorIdFor = (field: string) => `${field}-error`

// A dialog opened from state has no trigger, so Radix returns focus to the
// body. Call `remember()` as it opens; its `onCloseAutoFocus` puts the keyboard
// back where it was, if that is still on the page.
export const useDialogReturn = () => {
	const from = useRef<HTMLElement | null>(null)
	return {
		remember: () => {
			from.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
		},
		onCloseAutoFocus: (event: Event) => {
			if (!from.current?.isConnected) return
			event.preventDefault()
			from.current.focus()
		}
	}
}
