import { Check, ExternalLink, Search } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { type ChoiceOption, type FieldType, registry, type Value, wallClockText } from '../../shared/field-types'
import { type DataColumn, type DataTable, records } from './client'

// One component per type for showing a value, editing it in the grid, and in
// the form (change 07). Keyed by the registry's type names: a type added to the
// registry without its components fails `tsc`.

// Choice pill colours that read well in light and dark.
const pillColours: Record<string, string> = {
	sky: 'bg-sky-100 text-sky-900 dark:bg-sky-900 dark:text-sky-100',
	green: 'bg-green-100 text-green-900 dark:bg-green-900 dark:text-green-100',
	amber: 'bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100',
	rose: 'bg-rose-100 text-rose-900 dark:bg-rose-900 dark:text-rose-100',
	violet: 'bg-violet-100 text-violet-900 dark:bg-violet-900 dark:text-violet-100',
	teal: 'bg-teal-100 text-teal-900 dark:bg-teal-900 dark:text-teal-100',
	orange: 'bg-orange-100 text-orange-900 dark:bg-orange-900 dark:text-orange-100',
	slate: 'bg-neutral-200 text-neutral-900 dark:bg-neutral-700 dark:text-neutral-100'
}
const colourFor = (options: ChoiceOption[] | undefined, value: string) => {
	const index = (options ?? []).findIndex((option) => option.value === value)
	const colour = options?.[index]?.colour ?? Object.keys(pillColours)[Math.max(0, index) % Object.keys(pillColours).length]
	return pillColours[colour] ?? pillColours.slate
}

export const Pill = ({ column, value }: { column: Pick<DataColumn, 'settings'>; value: string }) => (
	<span className={cn('inline-block max-w-full truncate rounded-full px-2 py-0.5 text-xs', colourFor(column.settings.options, value))}>{value}</span>
)

// A value as the grid shows it. A flagged value is shown as it was typed.
export function Display({ column, value, flag, link }: { column: DataColumn; value: Value; flag: string | null; link?: string }) {
	if (flag !== null) return <span className="truncate">{flag}</span>
	if (value === null || value === undefined) return null
	const info = registry[column.type]
	switch (column.type) {
		case 'yesNo':
			return (
				<span className={cn('inline-flex size-4 items-center justify-center rounded border', value ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>
					{value ? <Check aria-hidden="true" className="size-3" /> : null}
					<span className="sr-only">{value ? 'Yes' : 'No'}</span>
				</span>
			)
		case 'singleChoice':
			return <Pill column={column} value={String(value)} />
		case 'multipleChoice':
			return (
				<span className="flex min-w-0 gap-1 overflow-hidden">
					{(value as string[]).map((each) => (
						<Pill key={each} column={column} value={each} />
					))}
				</span>
			)
		case 'link':
			return <span className="truncate">{link ?? info.format(value, column.settings)}</span>
		case 'email':
		case 'url':
			return <span className="truncate text-sky-700 underline underline-offset-2 dark:text-sky-300">{String(value)}</span>
		default:
			return <span className="truncate">{info.format(value, column.settings)}</span>
	}
}

// ── Editing ─────────────────────────────────────────────────────────────────

// The text an editor starts from: the flagged text, or the value as a person types it.
export const editText = (column: DataColumn, value: Value, flag: string | null) => {
	if (flag !== null) return flag
	if (value === null || value === undefined) return ''
	switch (column.type) {
		case 'date':
			return String(value)
		case 'dateTime':
			// The viewer's own clock, as a date-time input shows it.
			return wallClockText(String(value))
		case 'number':
		case 'wholeNumber':
		case 'currency':
		case 'percent':
		case 'link':
			return String(value)
		case 'multipleChoice':
			return (value as string[]).join(', ')
		default:
			return registry[column.type].format(value, column.settings)
	}
}

export type EditorProps = {
	column: DataColumn
	draft: string
	setDraft: (text: string) => void
	// Save now with this text (choice and link editors pick and commit at once).
	commit: (text: string) => void
	cancel: () => void
	onKeyDown?: (event: KeyboardEvent) => void
	// A picker's search text: what was typed to open it, and after.
	search: string
	setSearch: (text: string) => void
	// The linked record's title, for a link cell.
	currentLabel?: string
	label: string
	table?: DataTable
	linkTarget?: DataTable
}

const inputClass = 'h-full w-full rounded-none border-0 px-2 shadow-none focus-visible:ring-0'

function TextEditor({ draft, setDraft, label, type = 'text', numeric }: EditorProps & { type?: string; numeric?: boolean }) {
	return (
		<Input
			aria-label={label}
			autoFocus
			type={type}
			inputMode={numeric ? 'decimal' : undefined}
			className={cn(inputClass, numeric && 'text-right')}
			value={draft}
			onChange={(event) => setDraft(event.target.value)}
		/>
	)
}

function LongTextEditor({ draft, setDraft, label, commit }: EditorProps) {
	return (
		<Textarea
			aria-label={label}
			autoFocus
			rows={4}
			className="absolute top-0 left-0 z-20 min-h-24 w-[max(100%,18rem)] rounded-md shadow-lg"
			value={draft}
			onChange={(event) => setDraft(event.target.value)}
			// Enter saves, Shift+Enter is a new line.
			onKeyDown={(event) => {
				if (event.key === 'Enter' && event.shiftKey) event.stopPropagation()
				else if (event.key === 'Enter') {
					event.preventDefault()
					event.stopPropagation()
					commit(draft)
				}
			}}
		/>
	)
}

// Pickers keep Enter to themselves: it picks (and the grid moves on), and must not
// also reach the grid, which would start editing the next cell.
const keepEnter = (event: KeyboardEvent) => {
	if (event.key === 'Enter') event.stopPropagation()
}

// A picker's search box takes focus as soon as it is on screen, before any
// key that follows the one that opened it.
const useFocusOnMount = () => {
	const ref = useRef<HTMLInputElement>(null)
	useLayoutEffect(() => {
		ref.current?.focus({ preventScroll: true })
	}, [])
	return ref
}

function ChoiceEditor({ column, draft, setDraft, commit, label, multiple, search, setSearch }: EditorProps & { multiple?: boolean }) {
	const options = (column.settings.options ?? []).map(({ value }) => value)
	const [chosen, setChosen] = useState<string[]>(() => draft.split(/[;,]/).map((part) => part.trim()).filter(Boolean))
	// Text kept as typed (flagged) that isn't an option: offered first, so Enter keeps it.
	const kept = !multiple && draft && !options.includes(draft) ? draft : null
	const current = multiple ? (chosen[0] ?? options[0]) : kept ? `keep:${kept}` : draft || '(none)'
	const input = useFocusOnMount()
	return (
		<div className="absolute top-0 left-0 z-20 w-64 rounded-md border bg-popover shadow-lg" onKeyDown={keepEnter}>
			<Command loop defaultValue={current}>
				<CommandInput ref={input} aria-label={label} placeholder="Find an option" value={search} onValueChange={setSearch} />
				<CommandList>
					<CommandEmpty>No such option</CommandEmpty>
					<CommandGroup>
						{kept && (
							<CommandItem value={`keep:${kept}`} keywords={[kept]} onSelect={() => commit(kept)}>
								Keep “{kept}”
							</CommandItem>
						)}
						{!multiple && (
							<CommandItem value="(none)" keywords={['none', 'no value', 'empty']} onSelect={() => commit('')}>
								<span className="text-muted-foreground">No value</span>
							</CommandItem>
						)}
						{options.map((value) => (
							<CommandItem
								key={value}
								value={value}
								onSelect={() => {
									if (!multiple) return commit(value)
									const next = chosen.includes(value) ? chosen.filter((each) => each !== value) : [...chosen, value]
									setChosen(next)
									// Tab, or Done, saves what is ticked.
									setDraft(next.join(', '))
									setSearch('')
								}}
							>
								{multiple && <Check aria-hidden="true" className={cn('size-4', !chosen.includes(value) && 'opacity-0')} />}
								<Pill column={column} value={value} />
							</CommandItem>
						))}
					</CommandGroup>
				</CommandList>
			</Command>
			{multiple && (
				<div className="flex justify-end border-t p-1.5">
					<Button type="button" size="sm" onClick={() => commit(chosen.join(', '))}>
						Done
					</Button>
				</div>
			)}
		</div>
	)
}

function LinkEditor({ draft, commit, label, linkTarget, search, setSearch, currentLabel }: EditorProps) {
	const [found, setFound] = useState<{ id: number; title: string | null }[]>([])
	useEffect(() => {
		if (!linkTarget) return
		let current = true
		const timer = setTimeout(async () => {
			const result = await records(linkTarget).get({ query: { q: search || undefined, limit: 20 } })
			if (current && result.data) setFound(result.data.records.map(({ id, title }) => ({ id, title })))
		}, 150)
		return () => {
			current = false
			clearTimeout(timer)
		}
	}, [search, linkTarget])
	// The linked record comes first until a search, so Enter keeps it.
	const linked = draft && !search ? [{ id: Number(draft), title: currentLabel ?? null }] : []
	const shown = [...linked, ...found.filter(({ id }) => !linked.some((each) => each.id === id))]
	const input = useFocusOnMount()
	return (
		<div className="absolute top-0 left-0 z-20 w-72 rounded-md border bg-popover shadow-lg" onKeyDown={keepEnter}>
			<Command shouldFilter={false} loop defaultValue={draft || '(none)'}>
				<CommandInput ref={input} aria-label={label} placeholder={`Find in ${linkTarget?.name ?? 'the linked table'}`} value={search} onValueChange={setSearch} />
				<CommandList>
					<CommandEmpty>No matching record</CommandEmpty>
					<CommandGroup>
						{shown.map(({ id, title }) => (
							<CommandItem key={id} value={String(id)} onSelect={() => commit(String(id))}>
								{title ?? `#${id}`}
							</CommandItem>
						))}
						<CommandItem value="(none)" onSelect={() => commit('')}>
							<span className="text-muted-foreground">No link</span>
						</CommandItem>
					</CommandGroup>
				</CommandList>
			</Command>
		</div>
	)
}

// The grid's editor for each type. Yes/No toggles and Attachment opens the form,
// so they have none.
export const gridEditors: Record<FieldType, ((props: EditorProps) => ReactNode) | null> = {
	text: (props) => <TextEditor {...props} />,
	longText: (props) => <LongTextEditor {...props} />,
	number: (props) => <TextEditor {...props} numeric />,
	wholeNumber: (props) => <TextEditor {...props} numeric />,
	currency: (props) => <TextEditor {...props} numeric />,
	percent: (props) => <TextEditor {...props} numeric />,
	yesNo: null,
	date: (props) => <TextEditor {...props} type={/^\d{4}-\d{2}-\d{2}$/.test(props.draft) || !props.draft ? 'date' : 'text'} />,
	dateTime: (props) => <TextEditor {...props} type={/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(props.draft) || !props.draft ? 'datetime-local' : 'text'} />,
	singleChoice: (props) => <ChoiceEditor {...props} />,
	multipleChoice: (props) => <ChoiceEditor {...props} multiple />,
	email: (props) => <TextEditor {...props} type="email" />,
	phone: (props) => <TextEditor {...props} type="tel" />,
	url: (props) => <TextEditor {...props} type="url" />,
	link: (props) => <LinkEditor {...props} />,
	attachment: null
}

// Types whose editor takes over typing (typing a letter starts it without replacing).
export const pickerTypes: FieldType[] = ['singleChoice', 'multipleChoice', 'link']

// ── The form's controls ─────────────────────────────────────────────────────

export type FormControlProps = {
	id: string
	column: DataColumn
	text: string
	onText: (text: string) => void
	invalid: boolean
	describedBy?: string
	linkTarget?: DataTable
	linkTitle?: string
}

function FormChoice({ id, column, text, onText, invalid, describedBy, multiple }: FormControlProps & { multiple?: boolean }) {
	const chosen = text.split(/[;,]/).map((part) => part.trim()).filter(Boolean)
	const options = column.settings.options ?? []
	// Up to five options: a radio group; otherwise a list of toggle buttons.
	if (!multiple && options.length <= 5)
		return (
			<div role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={describedBy} aria-invalid={invalid || undefined} className="flex flex-wrap gap-3">
				{['', ...options.map(({ value }) => value)].map((value) => (
					<label key={value || 'none'} className="flex items-center gap-1.5 text-sm">
						<input type="radio" name={id} checked={(chosen[0] ?? '') === value} onChange={() => onText(value)} className="size-4 accent-current" />
						{value ? <Pill column={column} value={value} /> : <span className="text-muted-foreground">None</span>}
					</label>
				))}
			</div>
		)
	return (
		<div role="group" aria-labelledby={`${id}-label`} aria-describedby={describedBy} className="flex flex-wrap gap-1.5">
			{options.map(({ value }) => {
				const on = chosen.includes(value)
				return (
					<button
						key={value}
						type="button"
						aria-pressed={on}
						onClick={() =>
							onText(
								multiple
									? (on ? chosen.filter((each) => each !== value) : [...chosen, value]).join(', ')
									: on
										? ''
										: value
							)
						}
						className={cn('rounded-full border px-2 py-0.5 text-xs transition-colors', on ? colourFor(options, value) : 'text-muted-foreground hover:bg-muted hover:text-foreground')}
					>
						{value}
					</button>
				)
			})}
		</div>
	)
}

function FormLink({ id, text, onText, invalid, describedBy, linkTarget, linkTitle }: FormControlProps) {
	const [open, setOpen] = useState(false)
	const [query, setQuery] = useState('')
	const [found, setFound] = useState<{ id: number; title: string | null }[]>([])
	const [title, setTitle] = useState(linkTitle ?? '')
	const button = useRef<HTMLButtonElement>(null)
	useEffect(() => setTitle(linkTitle ?? ''), [linkTitle])
	useEffect(() => {
		if (!open || !linkTarget) return
		let current = true
		const timer = setTimeout(async () => {
			const result = await records(linkTarget).get({ query: { q: query || undefined, limit: 20 } })
			if (current && result.data) setFound(result.data.records.map(({ id: recordId, title: found }) => ({ id: recordId, title: found })))
		}, 150)
		return () => {
			current = false
			clearTimeout(timer)
		}
	}, [query, open, linkTarget])
	return (
		<div className="relative">
			<Button
				ref={button}
				id={id}
				type="button"
				variant="outline"
				className="w-full justify-between font-normal"
				aria-invalid={invalid || undefined}
				aria-describedby={describedBy}
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			>
				<span className="truncate">{text ? title || `#${text}` : <span className="text-muted-foreground">Choose a record</span>}</span>
				<Search aria-hidden="true" className="size-4 opacity-60" />
			</Button>
			{open && (
				<div className="absolute z-30 mt-1 w-full rounded-md border bg-popover shadow-lg">
					<Command shouldFilter={false} loop onKeyDown={(event) => event.key === 'Escape' && (setOpen(false), button.current?.focus())}>
						<CommandInput aria-label={`Find in ${linkTarget?.name ?? 'the linked table'}`} autoFocus value={query} onValueChange={setQuery} />
						<CommandList>
							<CommandEmpty>No matching record</CommandEmpty>
							<CommandGroup>
								<CommandItem value="(none)" onSelect={() => (onText(''), setTitle(''), setOpen(false), button.current?.focus())}>
									<span className="text-muted-foreground">No link</span>
								</CommandItem>
								{found.map((record) => (
									<CommandItem
										key={record.id}
										value={String(record.id)}
										onSelect={() => {
											onText(String(record.id))
											setTitle(record.title ?? `#${record.id}`)
											setOpen(false)
											button.current?.focus()
										}}
									>
										{record.title ?? `#${record.id}`}
									</CommandItem>
								))}
							</CommandGroup>
						</CommandList>
					</Command>
				</div>
			)}
		</div>
	)
}

const formInput =
	(type: string, extra: { prefix?: (column: DataColumn) => string; suffix?: string; numeric?: boolean } = {}) =>
	({ id, column, text, onText, invalid, describedBy }: FormControlProps) => (
		<div className="flex items-center gap-1.5">
			{extra.prefix && <span className="text-sm text-muted-foreground" aria-hidden="true">{extra.prefix(column)}</span>}
			<Input
				id={id}
				type={type}
				inputMode={extra.numeric ? 'decimal' : undefined}
				className={cn(extra.numeric && 'text-right')}
				value={text}
				aria-invalid={invalid || undefined}
				aria-describedby={describedBy}
				onChange={(event) => onText(event.target.value)}
			/>
			{extra.suffix && <span className="text-sm text-muted-foreground" aria-hidden="true">{extra.suffix}</span>}
		</div>
	)

export const formControls: Record<FieldType, ((props: FormControlProps) => ReactNode) | null> = {
	text: formInput('text'),
	longText: ({ id, text, onText, invalid, describedBy }) => (
		<Textarea id={id} rows={4} value={text} aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(event) => onText(event.target.value)} />
	),
	number: formInput('text', { numeric: true }),
	wholeNumber: formInput('text', { numeric: true }),
	currency: formInput('text', { numeric: true, prefix: (column) => column.settings.currency ?? '₹' }),
	percent: formInput('text', { numeric: true, suffix: '%' }),
	yesNo: ({ id, text, onText, describedBy }) => (
		<Switch id={id} checked={text === 'Yes' || text === 'true'} aria-describedby={describedBy} onCheckedChange={(checked) => onText(checked ? 'Yes' : 'No')} />
	),
	date: ({ text, ...props }) => formInput(/^\d{4}-\d{2}-\d{2}$/.test(text) || !text ? 'date' : 'text')({ text, ...props }),
	dateTime: ({ text, ...props }) => formInput(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(text) || !text ? 'datetime-local' : 'text')({ text, ...props }),
	singleChoice: (props) => <FormChoice {...props} />,
	multipleChoice: (props) => <FormChoice {...props} multiple />,
	email: formInput('email'),
	phone: formInput('tel'),
	url: formInput('url'),
	link: (props) => <FormLink {...props} />,
	// Files have their own panel in the form.
	attachment: null
}

// Text for the form from a record's value: the editor's text, but Yes/No reads Yes or No.
export const formText = (column: DataColumn, value: Value, flag: string | null) =>
	column.type === 'yesNo' && flag === null ? (value === null ? '' : value ? 'Yes' : 'No') : editText(column, value, flag)

export const LinkOut = ({ href }: { href: string }) => (
	<a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sky-700 underline dark:text-sky-300">
		Open <ExternalLink aria-hidden="true" className="size-3" />
	</a>
)
