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
