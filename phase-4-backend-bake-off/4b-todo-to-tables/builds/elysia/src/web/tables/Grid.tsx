import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowLeft, ArrowRight, EyeOff, Maximize2, MoreVertical, Plus, SortAsc, SortDesc } from 'lucide-react'
import { type ClipboardEvent, type KeyboardEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { registry, type Value } from '../../shared/field-types'
import { newRequestId, sentence } from '../api'
import { type Cell, cellOf, type DataColumn, type DataRecord, type DataTable, outcome, records } from './client'
import { Display, editText, gridEditors, pickerTypes } from './cells'

// The spreadsheet grid (change 07): a DOM grid following the WAI-ARIA grid
// pattern, one roving tab stop, rows virtualised. Every edit is saved as it's
// made, carrying the version of the record this browser loaded; saves for one
// record go one after another so versions chain.

const ROW_HEIGHT = 36
const NUMBER_WIDTH = 56

type Position = { row: number; col: number }
// A row not yet created: it becomes a record once its required cells have values.
type Draft = { key: number; cells: Record<string, Cell>; requestId: string; saving: boolean; missing: string[] }
type Change = { recordId: number; column: DataColumn; before: Cell; after: Cell }
// One undo step: cells changed, and rows it added (by draft key), which undo removes.
type Step = { changes: Change[]; added: number[] }
type Conflict = { recordId: number; column: DataColumn; mine: Cell; theirs: Cell; by: string | null; title: string | null }

export type GridProps = {
	table: DataTable
	columns: DataColumn[]
	widths: Record<string, number>
	linkTargets: Map<number, DataTable>
	records: DataRecord[]
	total: number
	loading: boolean
	onLoadMore: () => void
	onRecord: (record: DataRecord) => void
	onRecordAdded: (record: DataRecord) => void
	onRecordRemoved: (id: number) => void
	onOpen: (record: DataRecord) => void
	onResize: (column: string, width: number) => void
	onMove: (column: string, by: -1 | 1) => void
	// A header dropped on another: put it before that one.
	onReorder: (column: string, before: string) => void
	onHide: (column: string) => void
	onSort: (column: string, direction: 'asc' | 'desc') => void
	onStatus: (message: string | null) => void
}

// ── Clipboard text, as Excel writes and reads it ────────────────────────────

const tsvCell = (text: string) => (/[\t\n\r"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)
export const toTsv = (rows: string[][]) => rows.map((row) => row.map(tsvCell).join('\t')).join('\n')
export const parseTsv = (text: string): string[][] => {
	const rows: string[][] = []
	let row: string[] = []
	let cell = ''
	let quoted = false
	for (let i = 0; i < text.length; i++) {
		const char = text[i]
		if (quoted) {
			if (char === '"' && text[i + 1] === '"') {
				cell += '"'
				i++
			} else if (char === '"') quoted = false
			else cell += char
		} else if (char === '"' && cell === '') quoted = true
		else if (char === '\t') {
			row.push(cell)
			cell = ''
		} else if (char === '\n' || char === '\r') {
			if (char === '\r' && text[i + 1] === '\n') i++
			row.push(cell)
			rows.push(row)
			row = []
			cell = ''
		} else cell += char
	}
	if (cell !== '' || row.length) {
		row.push(cell)
		rows.push(row)
	}
	return rows
}

// A person's text as a cell: the value if it fits the type, else kept as typed (flagged).
const parseText = (column: DataColumn, text: string): Cell => {
	if (!text.trim()) return { value: null, flag: null }
	const parsed = registry[column.type].parse(text, column.settings)
	return parsed.ok ? { value: parsed.value, flag: null } : { value: null, flag: text }
}
const sameCell = (a: Cell, b: Cell) => a.flag === b.flag && JSON.stringify(a.value) === JSON.stringify(b.value)
const cellText = (column: DataColumn, cell: Cell, link?: string) =>
	cell.flag ?? (cell.value === null ? '' : column.type === 'link' && link ? link : registry[column.type].format(cell.value, column.settings))
// A write for the API: values that fit, and flagged text for those that don't.
const writeOf = (changes: { column: DataColumn; cell: Cell }[]) => {
	const values: Record<string, Value> = {}
	const flagged: Record<string, string | null> = {}
	for (const { column, cell } of changes) {
		if (cell.flag !== null) flagged[column.dbName] = cell.flag
		else values[column.dbName] = cell.value
	}
	return { values, flagged }
}

export function Grid(props: GridProps) {
	const { table, columns, widths, linkTargets, records: loaded, total } = props
	const [active, setActiveState] = useState<Position>({ row: 0, col: 0 })
	// The active cell now, for keys that arrive before React re-renders.
	const activeRef = useRef<Position>({ row: 0, col: 0 })
	const setActive = (next: Position | ((current: Position) => Position)) => {
		const value = typeof next === 'function' ? next(activeRef.current) : next
		activeRef.current = value
		setActiveState(value)
	}
	// The other corner of a range selection (Shift+arrows, Shift+click, drag).
	const [anchor, setAnchor] = useState<Position | null>(null)
	// The editor's text, and a picker's search.
	type Editing = { draft: string; search: string }
	const [editing, setEditingState] = useState<Editing | null>(null)
	// Keys can arrive faster than React renders: the latest editing state, now.
	const editingRef = useRef<Editing | null>(null)
	const setEditing = (next: Editing | null) => {
		editingRef.current = next
		setEditingState(next)
	}
	const [drafts, setDraftsState] = useState<Draft[]>([])
	// The latest drafts, for work that finishes after a render (a row being created).
	const draftsRef = useRef<Draft[]>([])
	// The ref changes at once; React renders from it.
	const setDrafts = (update: Draft[] | ((current: Draft[]) => Draft[])) => {
		const next = typeof update === 'function' ? update(draftsRef.current) : update
		draftsRef.current = next
		setDraftsState(next)
	}
	const [conflicts, setConflicts] = useState<Conflict[]>([])
	const [problems, setProblems] = useState<string[]>([])
	const [pasteOverflow, setPasteOverflow] = useState<{ rows: string[][]; at: Position; extra: number } | null>(null)
	const undo = useRef<Step[]>([])
	// Rows undone while still being created: removed as soon as they exist.
	const undoneDrafts = useRef(new Set<number>())
	// Each record's latest version known here, and its queue of saves.
	const versions = useRef(new Map<number, number>())
	const queues = useRef(new Map<number, Promise<unknown>>())
	const scroller = useRef<HTMLDivElement>(null)
	const grid = useRef<HTMLDivElement>(null)
	const dragging = useRef(false)
	const draftKey = useRef(-1)
	// A created row keeps its draft's key, so it isn't remounted (and keeps focus).
	const rowKeys = useRef(new Map<number, string>())

	for (const record of loaded) {
		const known = versions.current.get(record.id)
		if (known === undefined || record.version > known) versions.current.set(record.id, record.version)
	}
	const rowCount = loaded.length + drafts.length
	const colCount = columns.length
	const recordAt = (row: number) => loaded[row]
	const draftAt = (row: number) => (row >= loaded.length ? draftsRef.current[row - loaded.length] : undefined)
	const cellAt = (row: number, column: DataColumn): Cell => {
		const record = recordAt(row)
		if (record) return cellOf(record, column)
		return draftAt(row)?.cells[column.dbName] ?? { value: null, flag: null }
	}

	const virtualizer = useVirtualizer({ count: rowCount, getScrollElement: () => scroller.current, estimateSize: () => ROW_HEIGHT, overscan: 12 })
	const items = virtualizer.getVirtualItems()
	useEffect(() => {
		const last = items.at(-1)
		if (last && last.index >= loaded.length - 40 && loaded.length < total && !props.loading) props.onLoadMore()
	}, [items.at(-1)?.index, loaded.length, total, props.loading])

	// Keep the active cell on the grid as rows and columns change.
	useEffect(() => {
		setActive((current) => ({ row: Math.min(current.row, Math.max(0, rowCount - 1)), col: Math.min(current.col, Math.max(-1, colCount - 1)) }))
	}, [rowCount, colCount])

	// Focus a cell now, if it's on screen: the next keys must reach it even
	// before React re-renders.
	const focusCell = (position: Position) => {
		const cell = grid.current?.querySelector<HTMLElement>(`[data-row="${position.row}"][data-col="${position.col}"]`)
		if (!cell) return false
		cell.focus({ preventScroll: true })
		return true
	}
	const focusActive = useCallback(() => {
		requestAnimationFrame(() => {
			// An editor opened since this was asked for (a fast Enter): it keeps the focus.
			if (editingRef.current) return
			const active = activeRef.current
			const selector = `[data-row="${active.row}"][data-col="${active.col}"]`
			grid.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
		})
	}, [active])
	const hadFocus = useRef(false)
	useEffect(() => {
		if (!editing && hadFocus.current) focusActive()
	}, [active, editing])
	// Rows arriving or turning into records must not leave the keyboard nowhere.
	useEffect(() => {
		if (!editingRef.current && hadFocus.current && document.activeElement === document.body) focusActive()
	}, [loaded, drafts])

	const moveTo = (next: Position, extend = false) => {
		const active = activeRef.current
		const row = Math.max(0, Math.min(rowCount - 1, next.row))
		const col = Math.max(-1, Math.min(colCount - 1, next.col))
		if (extend) setAnchor((current) => current ?? active)
		else setAnchor(null)
		setActive({ row, col })
		virtualizer.scrollToIndex(row, { align: 'auto' })
		hadFocus.current = true
		focusCell({ row, col })
	}

	const selection = useMemo(() => {
		const other = anchor ?? active
		return {
			top: Math.min(active.row, other.row),
			bottom: Math.max(active.row, other.row),
			left: Math.max(0, Math.min(active.col, other.col)),
			right: Math.max(active.col, other.col)
		}
	}, [active, anchor])
	const inSelection = (row: number, col: number) =>
		anchor !== null && row >= selection.top && row <= selection.bottom && col >= selection.left && col <= selection.right

	// ── Saving ─────────────────────────────────────────────────────────────

	const enqueue = (recordId: number, work: () => Promise<void>) => {
		const previous = queues.current.get(recordId) ?? Promise.resolve()
		const next = previous.then(work, work)
		queues.current.set(recordId, next)
		return next
	}

	// Saves changes to one record: shows them at once, then saves on the version this browser has.
	const saveRecord = (record: DataRecord, changes: { column: DataColumn; cell: Cell }[], remember: boolean) => {
		const real = changes.filter(({ column, cell }) => !sameCell(cellOf(record, column), cell))
		if (!real.length) return
		const optimistic: DataRecord = {
			...record,
			values: { ...record.values, ...Object.fromEntries(real.map(({ column, cell }) => [column.dbName, cell.value])) },
			flagged: {
				...Object.fromEntries(Object.entries(record.flagged).filter(([key]) => !real.some(({ column }) => column.dbName === key))),
				...Object.fromEntries(real.filter(({ cell }) => cell.flag !== null).map(({ column, cell }) => [column.dbName, cell.flag!]))
			}
		}
		props.onRecord(optimistic)
		if (remember) undo.current.push({ changes: real.map(({ column, cell }) => ({ recordId: record.id, column, before: cellOf(record, column), after: cell })), added: [] })
		setConflicts((current) => current.filter((conflict) => !(conflict.recordId === record.id && real.some(({ column }) => column.id === conflict.column.id))))
		props.onStatus('Saving…')
		return enqueue(record.id, async () => {
			const result = await outcome(
				() => records(table)({ id: record.id }).patch({ ...writeOf(real), version: versions.current.get(record.id) ?? record.version }),
				"Couldn't save"
			)
			if (result.ok) {
				versions.current.set(record.id, result.data.version)
				props.onRecord(result.data)
				props.onStatus(`Saved ${record.title ? `“${record.title}”` : 'the change'}`)
				return
			}
			if (result.status === 409 && result.body?.current) {
				const current = result.body.current as DataRecord
				versions.current.set(record.id, current.version)
				props.onRecord(current)
				props.onStatus(null)
				setConflicts((existing) => [
					...existing.filter((conflict) => !(conflict.recordId === record.id && real.some(({ column }) => column.id === conflict.column.id))),
					...real.map(({ column, cell }) => ({
						recordId: record.id,
						column,
						mine: cell,
						theirs: cellOf(current, column),
						by: current.modifiedBy?.email ?? null,
						title: current.title
					}))
				])
				return
			}
			// Refused (a duplicate, say) or not saved: back to what was there, and say why.
			props.onRecord({ ...optimistic, values: record.values, flagged: record.flagged })
			props.onStatus(null)
			setProblems((current) => [...current, `Not saved: ${sentence(result.message)}`])
		})
	}

	const draftMissing = (cells: Record<string, Cell>) =>
		table.columns
			.filter((column) => column.required && column.type !== 'attachment')
			.filter((column) => {
				const cell = cells[column.dbName]
				return !cell || (cell.value === null && cell.flag === null)
			})
			.map((column) => column.name)

	// A draft row: created once every required cell has a value.
	const saveDraft = async (given: Draft) => {
		const draft = draftsRef.current.find((each) => each.key === given.key)
		if (!draft) return
		const missing = draftMissing(draft.cells)
		setDrafts((current) => current.map((each) => (each.key === draft.key ? { ...each, missing } : each)))
		if (missing.length || draft.saving) return
		setDrafts((current) => current.map((each) => (each.key === draft.key ? { ...each, saving: true } : each)))
		props.onStatus('Adding…')
		const changes = table.columns.filter((column) => draft.cells[column.dbName]).map((column) => ({ column, cell: draft.cells[column.dbName] }))
		const result = await outcome(() => records(table).post({ ...writeOf(changes), requestId: draft.requestId }), "Couldn't add the row")
		if (result.ok) {
			if (undoneDrafts.current.delete(draft.key)) {
				// Undone while it was being created: it goes again at once.
				setDrafts((current) => current.filter((each) => each.key !== draft.key))
				void records(table)({ id: result.data.id }).delete()
				return
			}
			// Cells typed while it was being created are saved to the new record.
			const latest = draftsRef.current.find((each) => each.key === draft.key)
			rowKeys.current.set(result.data.id, `d${draft.key}`)
			setDrafts((current) => current.filter((each) => each.key !== draft.key))
			props.onRecordAdded(result.data)
			props.onStatus(`Added ${result.data.title ? `“${result.data.title}”` : 'a row'}`)
			const later = latest
				? table.columns
						.filter((column) => latest.cells[column.dbName] && !sameCell(latest.cells[column.dbName], cellOf(result.data, column)))
						.map((column) => ({ column, cell: latest.cells[column.dbName] }))
				: []
			if (later.length) void saveRecord(result.data, later, false)
		} else {
			setDrafts((current) => current.map((each) => (each.key === draft.key ? { ...each, saving: false } : each)))
			props.onStatus(null)
			setProblems((current) => [...current, `Row not added: ${sentence(result.message)}`])
		}
	}

	// `remember` false: the caller records the undo step (a paste is one step).
	const setCells = (row: number, changes: { column: DataColumn; cell: Cell }[], remember = true) => {
		const record = recordAt(row)
		if (record) return saveRecord(record, changes, remember)
		const draft = draftAt(row)
		if (!draft) return
		const cells = Object.fromEntries(changes.map(({ column, cell }) => [column.dbName, cell]))
		setDrafts((current) => current.map((each) => (each.key === draft.key ? { ...each, cells: { ...each.cells, ...cells } } : each)))
		return saveDraft(draft)
	}

	const commit = (text: string, then?: Position) => {
		const active = activeRef.current
		const column = columns[active.col]
		setEditing(null)
		if (column) {
			const before = cellAt(active.row, column)
			if (text !== editText(column, before.value, before.flag)) void setCells(active.row, [{ column, cell: parseText(column, text) }])
		}
		if (then) moveTo(then)
		else if (!focusCell(active)) focusActive()
	}

	const addRow = (count = 1, edit = true) => {
		const added: Draft[] = Array.from({ length: count }, () => ({ key: draftKey.current--, cells: {}, requestId: newRequestId(), saving: false, missing: [] }))
		// The row count now, not at the last render: two adds before a render land on two rows.
		const row = loaded.length + draftsRef.current.length
		setDrafts((current) => [...current, ...added])
		if (edit) {
			setActive({ row, col: 0 })
			setAnchor(null)
			hadFocus.current = true
			requestAnimationFrame(() => virtualizer.scrollToIndex(row))
			if (columns[0] && gridEditors[columns[0].type]) setEditing({ draft: '', search: '' })
		}
		return added
	}

	// ── Undo, copy, paste ───────────────────────────────────────────────────

	const undoLast = () => {
		const step = undo.current.pop()
		if (!step) return
		const { changes, added } = step
		// Rows the step added: a draft goes; a created row is deleted.
		for (const key of added) {
			const draft = draftsRef.current.find((each) => each.key === key)
			if (draft?.saving) undoneDrafts.current.add(key)
			else if (draft) setDrafts((current) => current.filter((each) => each.key !== key))
			else {
				const recordId = [...rowKeys.current].find(([, rowKey]) => rowKey === `d${key}`)?.[0]
				if (recordId !== undefined) {
					props.onRecordRemoved(recordId)
					void records(table)({ id: recordId }).delete()
				}
			}
		}
		const byRecord = new Map<number, { column: DataColumn; cell: Cell }[]>()
		for (const change of changes) byRecord.set(change.recordId, [...(byRecord.get(change.recordId) ?? []), { column: change.column, cell: change.before }])
		for (const [recordId, cells] of byRecord) {
			const record = loaded.find(({ id }) => id === recordId)
			if (record) void saveRecord(record, cells, false)
		}
		props.onStatus('Undone')
	}

	const onCopy = (event: ClipboardEvent) => {
		if (editing) return
		const rows: string[][] = []
		for (let row = selection.top; row <= selection.bottom; row++) {
			const record = recordAt(row)
			rows.push(
				columns.slice(selection.left, selection.right + 1).map((column) => cellText(column, cellAt(row, column), record?.links[column.dbName]))
			)
		}
		event.clipboardData.setData('text/plain', toTsv(rows))
		event.preventDefault()
		props.onStatus(`Copied ${rows.length * (selection.right - selection.left + 1)} cell${rows.length * (selection.right - selection.left + 1) === 1 ? '' : 's'}`)
	}

	// `added`: the draft keys of new rows this paste made, undone with it.
	const applyPaste = (rows: string[][], at: Position, rowLimit: number, added: number[] = []) => {
		let flagged = 0
		const step: Change[] = []
		for (const [offset, values] of rows.entries()) {
			const row = at.row + offset
			if (row >= rowLimit) break
			const changes = values
				.map((text, index) => ({ column: columns[Math.max(0, at.col) + index], text }))
				.filter(({ column }) => column && column.type !== 'attachment')
				.map(({ column, text }) => {
					const cell = parseText(column, text)
					if (cell.flag !== null) flagged++
					return { column, cell }
				})
			const record = recordAt(row)
			if (record)
				for (const { column, cell } of changes)
					if (!sameCell(cellOf(record, column), cell)) step.push({ recordId: record.id, column, before: cellOf(record, column), after: cell })
			void setCells(row, changes, false)
		}
		if (step.length || added.length) undo.current.push({ changes: step, added })
		props.onStatus(flagged ? `Pasted; ${flagged} value${flagged === 1 ? " doesn't" : "s don't"} fit and ${flagged === 1 ? 'is' : 'are'} flagged` : 'Pasted')
	}

	const onPaste = (event: ClipboardEvent) => {
		if (editing) return
		const rows = parseTsv(event.clipboardData.getData('text/plain'))
		event.preventDefault()
		if (!rows.length) return
		const at = { row: selection.top, col: selection.left }
		const extra = at.row + rows.length - rowCount
		if (extra > 0) setPasteOverflow({ rows, at, extra })
		else applyPaste(rows, at, rowCount)
	}

	// ── Keys ───────────────────────────────────────────────────────────────

	// `initial` replaces the text; `search` opens a picker searching for it.
	const startEditing = (initial?: string, search = '') => {
		const active = activeRef.current
		const column = columns[active.col]
		if (!column) {
			const record = recordAt(active.row)
			if (record) props.onOpen(record)
			return
		}
		if (column.type === 'yesNo') {
			const cell = cellAt(active.row, column)
			void setCells(active.row, [{ column, cell: { value: !(cell.value === true), flag: null } }])
			return
		}
		if (column.type === 'attachment') {
			const record = recordAt(active.row)
			if (record) props.onOpen(record)
			return
		}
		const cell = cellAt(active.row, column)
		setEditing({ draft: initial ?? editText(column, cell.value, cell.flag), search })
	}

	const onKeyDown = (event: KeyboardEvent) => {
		const active = activeRef.current
		const mod = event.metaKey || event.ctrlKey
		const current = editingRef.current
		if (current) {
			const inEditor = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
			const picker = columns[active.col] && pickerTypes.includes(columns[active.col].type)
			if (event.key === 'Escape') {
				event.preventDefault()
				setEditing(null)
				if (!focusCell(active)) focusActive()
			} else if (event.key === 'Enter' && picker) {
				// The picker handles its own Enter.
				event.preventDefault()
			} else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
				event.preventDefault()
				commit(current.draft, { row: active.row + (event.shiftKey ? -1 : 1), col: active.col })
			} else if (event.key === 'Tab') {
				event.preventDefault()
				commit(current.draft, { row: active.row, col: active.col + (event.shiftKey ? -1 : 1) })
			} else if (!inEditor && event.key.length === 1 && !mod) {
				// Typed before the editor took focus: it still belongs to the cell (a picker's search).
				event.preventDefault()
				setEditing(picker ? { ...current, search: current.search + event.key } : { ...current, draft: current.draft + event.key })
			}
			return
		}
		if (mod && event.key.toLowerCase() === 'z') {
			event.preventDefault()
			return undoLast()
		}
		const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
		if (moves[event.key]) {
			event.preventDefault()
			const [dr, dc] = moves[event.key]
			if (mod) return moveTo({ row: dr ? (dr < 0 ? 0 : rowCount - 1) : active.row, col: dc ? (dc < 0 ? 0 : colCount - 1) : active.col }, event.shiftKey)
			return moveTo({ row: active.row + dr, col: active.col + dc }, event.shiftKey)
		}
		if (event.key === 'Tab') {
			// Tab moves across the row and on to the next; it leaves the grid from the last cell.
			const forward = !event.shiftKey
			const atEnd = forward ? active.row === rowCount - 1 && active.col === colCount - 1 : active.row === 0 && active.col <= -1
			if (atEnd) return
			event.preventDefault()
			if (forward) moveTo(active.col < colCount - 1 ? { row: active.row, col: active.col + 1 } : { row: active.row + 1, col: -1 })
			else moveTo(active.col > -1 ? { row: active.row, col: active.col - 1 } : { row: active.row - 1, col: colCount - 1 })
			return
		}
		if (event.key === 'Home') return event.preventDefault(), moveTo({ row: mod ? 0 : active.row, col: -1 })
		if (event.key === 'End') return event.preventDefault(), moveTo({ row: mod ? rowCount - 1 : active.row, col: colCount - 1 })
		if (event.key === 'Enter' || event.key === 'F2') return event.preventDefault(), startEditing()
		if (event.key === ' ') {
			event.preventDefault()
			const column = columns[active.col]
			if (!column || column.type === 'yesNo' || column.type === 'attachment') startEditing()
			return
		}
		if (event.key === 'Delete' || event.key === 'Backspace') {
			event.preventDefault()
			for (let row = selection.top; row <= selection.bottom; row++)
				void setCells(
					row,
					columns
						.slice(selection.left, selection.right + 1)
						.filter((column) => column.type !== 'attachment')
						.map((column) => ({ column, cell: { value: null, flag: null } }))
				)
			return
		}
		// Typing replaces the cell (a picker opens with the letter as its search).
		if (event.key.length === 1 && !mod && !event.altKey && columns[active.col] && gridEditors[columns[active.col].type]) {
			event.preventDefault()
			if (pickerTypes.includes(columns[active.col].type)) startEditing(undefined, event.key)
			else startEditing(event.key)
		}
	}

	// Focus that arrives some other way (a screen reader, a script) moves the active cell too.
	const onCellFocus = (row: number, col: number) => {
		if (editingRef.current) return
		const current = activeRef.current
		if (current.row !== row || current.col !== col) {
			setAnchor(null)
			setActive({ row, col })
		}
		hadFocus.current = true
	}

	// When Add row was pressed. The new row moves the button down, so the second
	// press of a double-click lands on that row: it belongs to the button, not the cell.
	const addRowPressedAt = useRef(0)
	const onCellMouseDown = (event: MouseEvent, row: number, col: number) => {
		if (event.detail > 1 && performance.now() - addRowPressedAt.current < 800) return event.preventDefault()
		if (editingRef.current) commit(editingRef.current.draft)
		if (event.shiftKey) moveTo({ row, col }, true)
		else {
			moveTo({ row, col })
			dragging.current = true
		}
	}
	useEffect(() => {
		const stop = () => (dragging.current = false)
		window.addEventListener('mouseup', stop)
		return () => window.removeEventListener('mouseup', stop)
	}, [])

	// ── Drawing ─────────────────────────────────────────────────────────────

	const widthOf = (column: DataColumn) => widths[column.dbName] ?? (column.type === 'longText' ? 260 : column.type === 'yesNo' ? 90 : 170)
	const totalWidth = NUMBER_WIDTH + columns.reduce((sum, column) => sum + widthOf(column), 0)
	const editorLabel = (column: DataColumn) => `${column.name}, row ${active.row + 1}`

	const header = (
		<div role="row" aria-rowindex={1} className="sticky top-0 z-10 flex border-b bg-muted text-xs font-medium text-neutral-700 dark:text-neutral-300" style={{ width: totalWidth }}>
			<div role="columnheader" aria-colindex={1} className="flex shrink-0 items-center justify-center border-r" style={{ width: NUMBER_WIDTH }}>
				<span className="sr-only">Row</span>#
			</div>
			{columns.map((column, index) => (
				<ColumnHeader
					key={column.id}
					column={column}
					index={index}
					width={widthOf(column)}
					last={index === columns.length - 1}
					first={index === 0}
					{...props}
				/>
			))}
		</div>
	)

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-2">
			{(conflicts.length > 0 || problems.length > 0) && (
				<div className="flex flex-col gap-1.5">
					{conflicts.map((conflict) => {
						const record = loaded.find(({ id }) => id === conflict.recordId)
						return (
							<div
								key={`${conflict.recordId}-${conflict.column.id}`}
								role="alert"
								className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100"
							>
								<span>
									{conflict.column.name} of “{conflict.title ?? `#${conflict.recordId}`}”: {conflict.by ?? 'someone else'} changed it to{' '}
									<b>{cellText(conflict.column, conflict.theirs, record?.links[conflict.column.dbName]) || 'nothing'}</b>; you typed{' '}
									<b>{cellText(conflict.column, conflict.mine) || 'nothing'}</b>.
								</span>
								<span className="ml-auto flex gap-1.5">
									<Button
										size="sm"
										onClick={() => record && void saveRecord(record, [{ column: conflict.column, cell: conflict.mine }], true)}
									>
										Keep mine
									</Button>
									<Button
										size="sm"
										variant="outline"
										onClick={() => setConflicts((current) => current.filter((each) => each !== conflict))}
									>
										Keep theirs
									</Button>
								</span>
							</div>
						)
					})}
					{problems.map((problem, index) => (
						<div key={index} role="alert" className="flex items-center gap-2 rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">
							{problem}
							<Button size="sm" variant="ghost" className="ml-auto" onClick={() => setProblems((current) => current.filter((_, each) => each !== index))}>
								Dismiss
							</Button>
						</div>
					))}
				</div>
			)}
			<div ref={scroller} className="relative min-h-64 flex-1 overflow-auto rounded-lg border bg-card">
				<div
					ref={grid}
					aria-busy={props.loading}
					role="grid"
					aria-label={table.name}
					aria-rowcount={total + drafts.length + 1}
					aria-colcount={colCount + 1}
					aria-multiselectable="true"
					className="text-sm"
					style={{ width: totalWidth }}
					onKeyDown={onKeyDown}
					onCopy={onCopy}
					onPaste={onPaste}
					onFocus={() => (hadFocus.current = true)}
				>
					<div role="rowgroup">{header}</div>
					<div role="rowgroup" className="relative" style={{ height: virtualizer.getTotalSize() }}>
						{items.map((item) => {
							const record = recordAt(item.index)
							const draft = draftAt(item.index)
							const rowIndex = item.index
							return (
								<div
									key={record ? (rowKeys.current.get(record.id) ?? `r${record.id}`) : `d${draft?.key}`}
									role="row"
									aria-rowindex={rowIndex + 2}
									data-record-id={record?.id}
									className="absolute left-0 flex border-b"
									style={{ top: item.start, height: ROW_HEIGHT, width: totalWidth }}
								>
									<div
										role="rowheader"
										aria-colindex={1}
										data-row={rowIndex}
										data-col={-1}
										tabIndex={active.row === rowIndex && active.col === -1 ? 0 : -1}
										title={record ? 'Open (Enter or Space)' : 'New row'}
										className={cn(
											'flex shrink-0 cursor-pointer items-center justify-center border-r bg-muted/60 text-xs text-muted-foreground outline-none',
											active.row === rowIndex && active.col === -1 && 'ring-2 ring-sky-600 ring-inset'
										)}
										style={{ width: NUMBER_WIDTH }}
										onMouseDown={(event) => onCellMouseDown(event, rowIndex, -1)}
										onFocus={() => onCellFocus(rowIndex, -1)}
										onDoubleClick={() => record && props.onOpen(record)}
										onClick={(event) => record && event.detail === 1 && active.col === -1 && props.onOpen(record)}
									>
										{record ? (
											<>
												{rowIndex + 1}
												<Maximize2 aria-hidden="true" className="ml-1 size-3 opacity-50" />
											</>
										) : (
											<span className="text-[11px]" title={draft?.missing.length ? `Needs ${draft.missing.join(', ')}` : undefined}>
												{draft?.saving ? 'Adding' : 'New'}
											</span>
										)}
									</div>
									{columns.map((column, colIndex) => {
										const cell = record ? cellOf(record, column) : (draft?.cells[column.dbName] ?? { value: null, flag: null })
										const isActive = active.row === rowIndex && active.col === colIndex
										const conflict = record && conflicts.find((each) => each.recordId === record.id && each.column.id === column.id)
										const missing = draft?.missing.includes(column.name)
										const Editor = gridEditors[column.type]
										return (
											<div
												key={column.id}
												role="gridcell"
												aria-colindex={colIndex + 2}
												aria-selected={inSelection(rowIndex, colIndex) || isActive}
												aria-invalid={cell.flag !== null || missing || undefined}
												aria-description={
													cell.flag !== null
														? `Doesn't fit ${registry[column.type].label}; kept as typed`
														: conflict
															? 'Changed by someone else'
															: missing
																? 'Required'
																: undefined
												}
												data-row={rowIndex}
												data-col={colIndex}
												tabIndex={isActive && !editing ? 0 : -1}
												title={cell.flag !== null ? `Doesn't fit ${registry[column.type].label}: kept as typed, fix it when you can` : undefined}
												className={cn(
													'relative flex shrink-0 items-center overflow-hidden border-r px-2 outline-none',
													registry[column.type].numeric && 'justify-end tabular-nums',
													inSelection(rowIndex, colIndex) && 'bg-sky-50 dark:bg-sky-950',
													cell.flag !== null && 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200',
													missing && 'bg-amber-50 dark:bg-amber-950',
													conflict && 'ring-2 ring-amber-500 ring-inset',
													isActive && 'ring-2 ring-sky-600 ring-inset',
													isActive && editing && 'overflow-visible p-0'
												)}
												style={{ width: widthOf(column) }}
												onMouseDown={(event) => onCellMouseDown(event, rowIndex, colIndex)}
												onFocus={(event) => event.target === event.currentTarget && onCellFocus(rowIndex, colIndex)}
												onMouseEnter={() => dragging.current && moveTo({ row: rowIndex, col: colIndex }, true)}
												onDoubleClick={() => {
													if (column.type !== 'yesNo') startEditing()
												}}
											>
												{isActive && editing && Editor ? (
													<Editor
														column={column}
														draft={editing.draft}
														setDraft={(draft) => editingRef.current && setEditing({ ...editingRef.current, draft })}
														search={editing.search}
														setSearch={(search) => editingRef.current && setEditing({ ...editingRef.current, search })}
														currentLabel={record?.links[column.dbName]}
														commit={(text) => commit(text, { row: active.row + 1, col: active.col })}
														cancel={() => setEditing(null)}
														label={editorLabel(column)}
														table={table}
														linkTarget={column.settings.linkTableId ? linkTargets.get(column.settings.linkTableId) : undefined}
													/>
												) : (
													<>
														<Display column={column} value={cell.value} flag={cell.flag} link={record?.links[column.dbName]} />
														{conflict && (
															<span className="ml-1 shrink-0 rounded bg-amber-100 px-1 text-[11px] text-amber-900 dark:bg-amber-900 dark:text-amber-100">
																You: {cellText(column, conflict.mine) || '—'}
															</span>
														)}
													</>
												)}
											</div>
										)
									})}
								</div>
							)
						})}
					</div>
				</div>
				<div className="sticky left-0 border-t bg-card" style={{ width: '100%' }}>
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="m-1 text-muted-foreground"
						// The new row's editor keeps the focus: a second click doesn't take it back,
						// and a double-click adds one row.
						onMouseDown={(event) => {
							event.preventDefault()
							addRowPressedAt.current = performance.now()
						}}
						onClick={(event) => event.detail <= 1 && addRow()}
					>
						<Plus aria-hidden="true" /> Add row
					</Button>
				</div>
			</div>
			<AlertDialog open={pasteOverflow !== null} onOpenChange={(open) => !open && setPasteOverflow(null)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							Add {pasteOverflow?.extra} row{pasteOverflow?.extra === 1 ? '' : 's'}?
						</AlertDialogTitle>
						<AlertDialogDescription>
							The pasted cells run {pasteOverflow?.extra} row{pasteOverflow?.extra === 1 ? '' : 's'} past the end of the table. Add{' '}
							{pasteOverflow?.extra === 1 ? 'it' : 'them'}, or paste only what fits.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel
							onClick={() => {
								if (pasteOverflow) applyPaste(pasteOverflow.rows, pasteOverflow.at, rowCount)
								setPasteOverflow(null)
							}}
						>
							Paste only what fits
						</AlertDialogCancel>
						<AlertDialogAction
							onClick={() => {
								if (!pasteOverflow) return
								const { rows, at, extra } = pasteOverflow
								setPasteOverflow(null)
								pasteIntoNewRows(rows, at, extra)
							}}
						>
							Add {pasteOverflow?.extra} row{pasteOverflow?.extra === 1 ? '' : 's'}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</div>
	)

	// Rows that fit go to existing rows; the rest become new rows (created when complete).
	function pasteIntoNewRows(rows: string[][], at: Position, extra: number) {
		const fresh = rows.slice(rows.length - extra).map((values) => {
			const cells: Record<string, Cell> = {}
			values.forEach((text, index) => {
				const column = columns[Math.max(0, at.col) + index]
				if (column && column.type !== 'attachment') cells[column.dbName] = parseText(column, text)
			})
			return { key: draftKey.current--, cells, requestId: newRequestId(), saving: false, missing: draftMissing(cells) }
		})
		setDrafts((current) => [...current, ...fresh])
		// One undo step for the whole paste, new rows included.
		applyPaste(rows.slice(0, rows.length - extra), at, rowCount, fresh.map(({ key }) => key))
		for (const draft of fresh) void saveDraft(draft)
	}
}

function ColumnHeader({
	column,
	index,
	width,
	first,
	last,
	onResize,
	onMove,
	onReorder,
	onHide,
	onSort
}: GridProps & { column: DataColumn; index: number; width: number; first: boolean; last: boolean }) {
	const startX = useRef(0)
	const startWidth = useRef(width)
	const [liveWidth, setLiveWidth] = useState<number | null>(null)
	const shown = liveWidth ?? width
	const onDragStart = (event: MouseEvent) => {
		event.preventDefault()
		event.stopPropagation()
		startX.current = event.clientX
		startWidth.current = width
		const move = (moveEvent: globalThis.MouseEvent) => setLiveWidth(Math.max(60, startWidth.current + moveEvent.clientX - startX.current))
		const up = (upEvent: globalThis.MouseEvent) => {
			window.removeEventListener('mousemove', move)
			window.removeEventListener('mouseup', up)
			setLiveWidth(null)
			onResize(column.dbName, Math.max(60, Math.round(startWidth.current + upEvent.clientX - startX.current)))
		}
		window.addEventListener('mousemove', move)
		window.addEventListener('mouseup', up)
	}
	return (
		<div
			role="columnheader"
			aria-colindex={index + 2}
			className="relative flex shrink-0 items-center gap-1 border-r px-2 py-1.5"
			style={{ width: shown }}
			draggable
			onDragStart={(event) => event.dataTransfer.setData('application/x-column', column.dbName)}
			onDragOver={(event) => event.dataTransfer.types.includes('application/x-column') && event.preventDefault()}
			onDrop={(event) => {
				const from = event.dataTransfer.getData('application/x-column')
				if (from && from !== column.dbName) onReorder(from, column.dbName)
			}}
		>
			<span className="min-w-0 flex-1 truncate" title={`${column.name} · ${registry[column.type].label}${column.required ? ' · required' : ''}`}>
				{column.name}
				{column.required && <span aria-hidden="true"> *</span>}
			</span>
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button type="button" variant="ghost" size="icon-xs" aria-label={`${column.name} column options`}>
						<MoreVertical aria-hidden="true" />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end">
					{registry[column.type].sqlType(column.settings) && (
						<>
							<DropdownMenuItem onSelect={() => onSort(column.dbName, 'asc')}>
								<SortAsc aria-hidden="true" /> Sort ascending
							</DropdownMenuItem>
							<DropdownMenuItem onSelect={() => onSort(column.dbName, 'desc')}>
								<SortDesc aria-hidden="true" /> Sort descending
							</DropdownMenuItem>
							<DropdownMenuSeparator />
						</>
					)}
					<DropdownMenuItem disabled={first} onSelect={() => onMove(column.dbName, -1)}>
						<ArrowLeft aria-hidden="true" /> Move left
					</DropdownMenuItem>
					<DropdownMenuItem disabled={last} onSelect={() => onMove(column.dbName, 1)}>
						<ArrowRight aria-hidden="true" /> Move right
					</DropdownMenuItem>
					<DropdownMenuItem onSelect={() => onResize(column.dbName, width + 40)}>Wider</DropdownMenuItem>
					<DropdownMenuItem onSelect={() => onResize(column.dbName, Math.max(60, width - 40))}>Narrower</DropdownMenuItem>
					<DropdownMenuSeparator />
					<DropdownMenuItem onSelect={() => onHide(column.dbName)}>
						<EyeOff aria-hidden="true" /> Hide column
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
			<span
				aria-hidden="true"
				className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-sky-400"
				onMouseDown={onDragStart}
				onClick={(event) => event.stopPropagation()}
			/>
		</div>
	)
}
