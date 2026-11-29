import test from 'node:test'
import assert from 'node:assert/strict'
import { copyStep, MAX_TASKS, parsePlayDoc, parseTasks, TASK_LENGTH, type PlayStep } from './playDoc.ts'
import { addTask, canAddTask, removeTask, renameTask, taskProgress, toggleTask } from './stepTasks.ts'

const blank: PlayStep = { id: 'setup', name: 'Setup', caption: '', elements: [] }

test('addTask appends an unticked task and trims it', () => {
  const one = addTask(blank, '  Take A Main safely ', 'a')
  assert.deepEqual(one.tasks, [{ id: 'a', text: 'Take A Main safely', done: false }])
  const two = addTask(one, 'Group for the execute', 'b')
  assert.deepEqual(two.tasks?.map(t => t.id), ['a', 'b'])
  assert.equal(blank.tasks, undefined)
})

test('addTask refuses blank text and a full list, and cuts a long task', () => {
  assert.equal(addTask(blank, '   ', 'a'), blank)
  let full = blank
  for (let i = 0; i < MAX_TASKS; i++) full = addTask(full, `Task ${i + 1}`, `t${i}`)
  assert.equal(full.tasks?.length, MAX_TASKS)
  assert.equal(canAddTask(full), false)
  assert.equal(addTask(full, 'One more', 'x'), full)
  assert.equal(addTask(blank, 'x'.repeat(TASK_LENGTH + 20), 'a').tasks?.[0].text.length, TASK_LENGTH)
})

test('toggleTask, renameTask and removeTask touch only their task', () => {
  const step = addTask(addTask(blank, 'One', 'a'), 'Two', 'b')
  const ticked = toggleTask(step, 'b')
  assert.deepEqual(ticked.tasks?.map(t => t.done), [false, true])
  assert.deepEqual(toggleTask(ticked, 'b').tasks?.map(t => t.done), [false, false])
  assert.equal(renameTask(step, 'a', 'First').tasks?.[0].text, 'First')
  assert.deepEqual(removeTask(step, 'a').tasks?.map(t => t.id), ['b'])
  assert.equal(toggleTask(step, 'missing'), step)
  assert.equal(renameTask(step, 'missing', 'x'), step)
  assert.equal(removeTask(step, 'missing'), step)
})

test('removing the last task drops the field', () => {
  const step = removeTask(addTask(blank, 'One', 'a'), 'a')
  assert.equal('tasks' in step, false)
  assert.deepEqual(step, blank)
})

test('taskProgress counts the ticked ones', () => {
  assert.equal(taskProgress(blank), null)
  assert.equal(taskProgress(null), null)
  assert.equal(taskProgress(toggleTask(addTask(addTask(blank, 'One', 'a'), 'Two', 'b'), 'a')), '1 of 2')
})

test('parseTasks keeps sound tasks and gives each an id of its own', () => {
  assert.deepEqual(parseTasks(undefined), [])
  assert.deepEqual(parseTasks('nope'), [])
  assert.deepEqual(
    parseTasks([
      { id: 'a', text: ' Take A Main ', done: true },
      { id: 'a', text: 'Smoke CT' },
      { text: 'Plant default', done: 'yes' },
      { id: 'b', text: '   ' },
      'not a task',
    ]),
    [
      { id: 'a', text: 'Take A Main', done: true },
      { id: 'a-2', text: 'Smoke CT', done: false },
      { id: 'task-3', text: 'Plant default', done: false },
    ],
  )
  assert.equal(parseTasks(Array.from({ length: MAX_TASKS + 5 }, (_, i) => ({ text: `Task ${i}` }))).length, MAX_TASKS)
})

test('a play keeps its tasks through parsePlayDoc, and a step without any has no field', () => {
  const doc = parsePlayDoc({
    version: 2,
    steps: [
      { id: 'setup', name: 'Setup', tasks: [{ id: 'a', text: 'Take A Main', done: true }] },
      { id: 'execute', name: 'Execute', tasks: [] },
    ],
  })
  assert.deepEqual(doc.steps[0].tasks, [{ id: 'a', text: 'Take A Main', done: true }])
  assert.equal('tasks' in doc.steps[1], false)
  assert.deepEqual(parsePlayDoc(JSON.parse(JSON.stringify(doc))), doc)
})

test('copyStep leaves the checklist behind', () => {
  const copy = copyStep(addTask(blank, 'One', 'a'), 'Execute')
  assert.equal('tasks' in copy, false)
})
