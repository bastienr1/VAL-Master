/**
 * A step's checklist (docs/plays-editor-v2.md §2.33): the edits the right
 * panel makes to it. Each returns a new step, or the same one when nothing
 * changes; a step whose last task goes loses the field, so a play without
 * tasks is saved as it always was.
 */

import { MAX_TASKS, TASK_LENGTH, type PlayStep, type StepTask } from './playDoc.ts'

const withTasks = (step: PlayStep, tasks: StepTask[]): PlayStep => {
  if (tasks.length > 0) return { ...step, tasks }
  const next = { ...step }
  delete next.tasks
  return next
}

/** True while the step can take one more task. */
export const canAddTask = (step: PlayStep): boolean => (step.tasks?.length ?? 0) < MAX_TASKS

/** The step with a new unticked task at the end. Blank text or a full list changes nothing. */
export function addTask(step: PlayStep, text: string, id: string): PlayStep {
  const said = text.trim().slice(0, TASK_LENGTH).trimEnd()
  if (!said || !canAddTask(step)) return step
  return withTasks(step, [...(step.tasks ?? []), { id, text: said, done: false }])
}

/** The step with that task ticked, or unticked when it was. */
export function toggleTask(step: PlayStep, id: string): PlayStep {
  if (!step.tasks?.some(t => t.id === id)) return step
  return withTasks(step, step.tasks.map(t => (t.id === id ? { ...t, done: !t.done } : t)))
}

/** The step with that task reworded, as typed (cut to the longest a task can be). */
export function renameTask(step: PlayStep, id: string, text: string): PlayStep {
  if (!step.tasks?.some(t => t.id === id)) return step
  return withTasks(step, step.tasks.map(t => (t.id === id ? { ...t, text: text.slice(0, TASK_LENGTH) } : t)))
}

/** The step without that task. */
export function removeTask(step: PlayStep, id: string): PlayStep {
  if (!step.tasks?.some(t => t.id === id)) return step
  return withTasks(step, step.tasks.filter(t => t.id !== id))
}

/** "2 of 3", or null when the step has no task. */
export function taskProgress(step: PlayStep | null | undefined): string | null {
  const tasks = step?.tasks ?? []
  return tasks.length > 0 ? `${tasks.filter(t => t.done).length} of ${tasks.length}` : null
}
