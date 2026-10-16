import { Star } from 'lucide-react'
import { type Data } from '@generated/data'
import { cn } from '~/lib/utils'
import { setStar } from '~/lib/shell'
import { useFeedback } from '~/lib/feedback'
import { Button } from '~/components/ui/button'

/**
 * "Star <project>" / "Unstar <project>" (change 06): pins the project as a
 * tab at the top of the body, for me only.
 */
export function StarButton({
  project,
  starred,
  className,
}: {
  project: Data.Project
  starred: boolean
  className?: string
}) {
  const feedback = useFeedback()
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className={cn('text-muted-foreground hover:text-amber-600', className)}
      aria-label={`${starred ? 'Unstar' : 'Star'} ${project.title}`}
      aria-pressed={starred}
      data-star={project.id}
      onClick={() => setStar(project, !starred, feedback)}
    >
      <Star
        className={cn('size-3.5', starred && 'fill-amber-500 text-amber-600')}
        aria-hidden="true"
      />
    </Button>
  )
}
