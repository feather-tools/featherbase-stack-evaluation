import { client } from '~/client'
import { router } from '@inertiajs/react'
import { type Data } from '@generated/data'
import { MoreHorizontal, Plus } from 'lucide-react'
import { type FormEvent, type ReactNode, useRef, useState } from 'react'
import { reloadList } from '~/lib/list'
import { focusFirst } from '~/lib/focus'
import { useFeedback } from '~/lib/feedback'
import { describe, isRetryable, statusOf } from '~/lib/api_errors'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { Button } from '~/components/ui/button'
import { StarButton } from '~/components/shell/star_button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '~/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'

export type Filter = 'all' | 'open' | 'done'

type Failure = { message: string; retry: boolean }

/**
 * A project title form: creating ("New project title", "Create project")
 * or renaming ("Project title", "Save", "Cancel"). A title that breaks the
 * rules isn't saved; the message is tied to the field and the text stays.
 */
function ProjectTitleForm({
  initial,
  fieldLabel,
  submitLabel,
  save,
  onCancel,
  idPrefix,
  children,
}: {
  initial: string
  fieldLabel: string
  submitLabel: string
  save: (title: string) => Promise<unknown>
  onCancel?: () => void
  idPrefix: string
  children?: ReactNode
}) {
  const [title, setTitle] = useState(initial)
  const [failure, setFailure] = useState<Failure | null>(null)
  const [saving, setSaving] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const feedback = useFeedback()
  const blank = title.trim() === ''
  const errorId = `${idPrefix}-error`

  async function send() {
    if (saving || blank) return
    setSaving(true)
    feedback.saving()
    try {
      await save(title)
      feedback.saved()
      setTitle(initial)
      setFailure(null)
      setSaving(false)
    } catch (error) {
      feedback.clear()
      setFailure({ message: describe(error), retry: isRetryable(error) })
      setSaving(false)
      field.current?.focus()
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    send()
  }

  return (
    <form className="flex flex-wrap items-start gap-2" onSubmit={submit} noValidate>
      <div className="min-w-0 flex-1 basis-48">
        <Label className={onCancel ? 'sr-only' : 'mb-1.5'} htmlFor={`${idPrefix}-title`}>
          {fieldLabel}
        </Label>
        <Input
          id={`${idPrefix}-title`}
          ref={field}
          value={title}
          autoFocus
          autoComplete="off"
          onChange={(event) => {
            setTitle(event.target.value)
            setFailure(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && onCancel) onCancel()
          }}
          aria-invalid={failure ? 'true' : 'false'}
          aria-describedby={failure ? errorId : undefined}
        />
        {failure && (
          <span className="mt-1 block text-sm text-destructive" id={errorId} role="alert">
            {failure.message}
          </span>
        )}
      </div>
      <div className={onCancel ? 'flex gap-2' : 'flex w-full justify-end gap-2'}>
        {children}
        {failure?.retry ? (
          <Button type="button" size={onCancel ? 'sm' : 'default'} onClick={send}>
            Retry
          </Button>
        ) : (
          <Button type="submit" size={onCancel ? 'sm' : 'default'} disabled={saving || blank}>
            {submitLabel}
          </Button>
        )}
        {onCancel && (
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}

/**
 * "New project" (change 06): a dialog with "New project title" and
 * "Create project". The new project appears on the Projects page and in
 * the sidebar at once; the dialog closes and focus returns to New project.
 */
export function NewProjectDialog() {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden="true" />
          New project
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
          <DialogDescription>
            Projects hold related tasks. Anyone signed in sees them.
          </DialogDescription>
        </DialogHeader>
        <ProjectTitleForm
          idPrefix="new-project"
          initial=""
          fieldLabel="New project title"
          submitLabel="Create project"
          save={async (title) => {
            await client.request('projects.store', { body: { title } })
            await reloadList()
            setOpen(false)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

/**
 * A project's header: its title (the view's title), its star, and a
 * "Project actions" menu with Rename project and Delete project. Deleting
 * works only once the project has no tasks; it then shows the Projects
 * page. After renaming or cancelling, focus is on "Project actions".
 */
export function ProjectHeader({
  project,
  starred,
  children,
}: {
  project: Data.Project
  starred: boolean
  /** What follows the title (the filters). */
  children?: ReactNode
}) {
  const [renaming, setRenaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const deleting = useRef(false)
  const opening = useRef(false)
  const feedback = useFeedback()

  function stopRenaming() {
    setRenaming(false)
    focusFirst(['[data-action="project-actions"]'])
  }

  function showProjects() {
    router.visit('/projects', { onSuccess: () => focusFirst(['#view-title']) })
  }

  async function destroy() {
    if (deleting.current) return
    deleting.current = true
    setError(null)
    feedback.saving()
    try {
      await client.request('projects.destroy', { params: { id: project.id } })
      feedback.saved()
      showProjects()
    } catch (failure) {
      if (statusOf(failure) === 404) {
        feedback.saved()
        showProjects()
      } else {
        feedback.clear()
        setError(describe(failure))
        focusFirst(['[data-action="project-actions"]'])
      }
    } finally {
      deleting.current = false
    }
  }

  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2">
        {renaming ? (
          <div className="min-w-0 flex-1">
            <ProjectTitleForm
              key={project.id}
              idPrefix={`project-${project.id}`}
              initial={project.title}
              fieldLabel="Project title"
              submitLabel="Save"
              onCancel={stopRenaming}
              save={async (title) => {
                await client.request('projects.update', {
                  params: { id: project.id },
                  body: { title },
                })
                await reloadList()
                stopRenaming()
              }}
            />
          </div>
        ) : (
          <>
            <h1
              id="view-title"
              tabIndex={-1}
              className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]"
            >
              {project.title}
            </h1>
            <StarButton project={project} starred={starred} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Project actions"
                  data-action="project-actions"
                  aria-describedby={error ? 'project-error' : undefined}
                  className="text-muted-foreground"
                >
                  <MoreHorizontal aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                onCloseAutoFocus={(event) => {
                  if (opening.current) {
                    opening.current = false
                    event.preventDefault()
                  }
                }}
              >
                <DropdownMenuItem
                  onSelect={() => {
                    opening.current = true
                    setError(null)
                    setRenaming(true)
                  }}
                >
                  Rename project
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={destroy}>
                  Delete project
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <p className="text-sm text-muted-foreground">Project</p>
          </>
        )}
        {children}
      </div>
      {error && (
        <p className="mt-2 text-sm text-destructive" id="project-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
