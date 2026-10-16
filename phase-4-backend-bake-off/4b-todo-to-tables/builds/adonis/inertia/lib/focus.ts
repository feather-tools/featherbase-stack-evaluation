/**
 * Where focus goes after an action (change 05). The list reloads after
 * every change, and a control may have gone (a deleted todo, a closed
 * editor), so focus is placed afterwards on the first candidate that
 * exists and is enabled. Candidates are CSS selectors; see `rowControl`.
 */
export function focusFirst(candidates: (string | null | undefined)[]) {
  requestAnimationFrame(() =>
    setTimeout(() => {
      for (const selector of candidates) {
        if (!selector) continue
        const element = document.querySelector<HTMLElement>(selector)
        if (element && !(element as HTMLButtonElement).disabled) {
          element.focus()
          return
        }
      }
    }, 0)
  )
}

/**
 * A control of one todo's row, in one list ("Todos" or "Titles to fix"):
 * data-action is "done", "priority", "project", "rename" or "delete".
 */
export function rowControl(list: string, todoId: number | string, action: string) {
  return `ul[aria-label="${list}"] > li[data-todo-id="${todoId}"] [data-action="${action}"]`
}

/**
 * The ids of the rows next to a row, read before a change that may remove
 * it, so focus can move to a neighbour afterwards.
 */
export function neighbours(row: HTMLElement | null) {
  const id = (element: Element | null | undefined) =>
    (element as HTMLElement | null)?.dataset?.todoId
  return { next: id(row?.nextElementSibling), previous: id(row?.previousElementSibling) }
}

export const NEW_TODO_FIELD = '#new-todo-title'
