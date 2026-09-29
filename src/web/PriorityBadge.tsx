import { ArrowDown, Flag, Minus } from 'lucide-react'
import { badgeVariants } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { type Priority, priorityLabels } from './api'

// Icon and word, never colour alone.
const icons = { high: Flag, normal: Minus, low: ArrowDown }
const colours: Record<Priority, string> = {
	high: 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100 dark:border-red-800 dark:bg-red-950 dark:text-red-200 dark:hover:bg-red-900',
	normal: 'border-neutral-300 bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700',
	low: 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-200 dark:hover:bg-sky-900'
}
// Done tasks' badges are muted but keep 4.5:1 contrast: grey, not faded.
const doneColours =
	'border-neutral-200 bg-neutral-50 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800'

type Props = {
	priority: Priority
	done: boolean
	describedBy?: string
	onChoose: () => void
}

// A shadcn Badge drawn as a button: choosing it moves to the next level.
export function PriorityBadge({ priority, done, describedBy, onChoose }: Props) {
	const Icon = icons[priority]
	return (
		<button
			type="button"
			aria-label={`Priority: ${priorityLabels[priority]}`}
			aria-describedby={describedBy}
			title="Change priority"
			onClick={onChoose}
			className={cn(badgeVariants({ variant: 'outline' }), 'h-6 cursor-pointer gap-1 px-2 transition-colors', done ? doneColours : colours[priority])}
		>
			<Icon aria-hidden="true" className="size-3" />
			{priorityLabels[priority]}
		</button>
	)
}
