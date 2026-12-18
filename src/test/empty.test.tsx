import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import { createBank, line } from '../bank.js'
import { emptyPattern } from '../pattern.js'
import App, { emptyText } from '../ui/app.js'
import Grid from '../ui/grid.js'
import { makeMachine } from './helpers.js'

const strip = (text = '') =>
  text
    .split(String.fromCodePoint(27))
    .map((part, index) =>
      index === 0 ? part : part.slice(part.indexOf('m') + 1)
    )
    .join('')

const delay = async (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

test('the empty-pattern line fits the window', (t) => {
  t.is(
    emptyText(78),
    "Empty pattern: press ' and type notes with Z–M, or Enter to record."
  )
  t.is(emptyText(44), "Press ' and type notes, or Enter to record.")
  t.true(emptyText(44).length <= 44)
})

test('an empty pattern says what to do under its first row', (t) => {
  const grid = (pattern = emptyPattern(16)) =>
    strip(
      render(
        <Grid
          pattern={pattern}
          cursor={0}
          playhead={undefined}
          perRow={8}
          emptyText="Type notes"
        />
      ).lastFrame()
    ).split('\n')
  const empty = grid()
  t.is(empty[2], 'Type notes')
  // Only once, under the first row.
  t.is(empty.filter((row) => row === 'Type notes').length, 1)
  t.false(grid(line('c2')).includes('Type notes'))
})

test('clearing the pattern shows the line, and a note takes it away', async (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  await delay(20)
  t.false(strip(app.lastFrame()).includes('Empty pattern'))
  app.stdin.write('\\')
  // Further apart than a held key's auto-repeat, so it's a second press.
  await delay(200)
  app.stdin.write('\\')
  await delay(200)
  t.regex(strip(app.lastFrame()), /Empty pattern: press ' and type notes/v)
  app.stdin.write("'")
  await delay(20)
  app.stdin.write('z')
  await delay(20)
  t.false(strip(app.lastFrame()).includes('Empty pattern'))
  app.unmount()
  machine.dispose()
})
