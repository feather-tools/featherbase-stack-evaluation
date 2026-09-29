import { ArrowDown, Flag, Minus } from 'lucide-react'
import { badgeVariants } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { type Priority, priorityLabels } from './api'

// Icon and word, never colour alone.
const icons = { high: Flag, normal: Minus, low: ArrowDown }
const colours: Record<Priority, string> = {
	high: 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100',
	normal: 'border-neutral-300 bg-neutral-100 text-neutral-700 hover:bg-neutral-200',
	low: 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100'
}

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
			className={cn(badgeVariants({ variant: 'outline' }), 'h-6 cursor-pointer gap-1 px-2', colours[priority], done && 'opacity-60')}
		>
			<Icon aria-hidden="true" className="size-3" />
			{priorityLabels[priority]}
		</button>
	)
}
