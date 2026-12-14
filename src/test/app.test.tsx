import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import { createBank, line } from '../bank.js'
import { DEFAULT_SOUND } from '../sound.js'
import App, { screenLayout, stepText } from '../ui/app.js'
import { cellText, contourLines, rowWidth } from '../ui/grid.js'
import { knobBar } from '../ui/knobs.js'
import { makeMachine } from './helpers.js'

/**
The frame's text without its colours and styles.
*/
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

test('the screen shows the tempo, the pattern and the knobs', (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  const frame = strip(app.lastFrame())
  t.regex(frame, /tBass/v)
  t.regex(frame, /120 BPM/v)
  t.regex(frame, /Cutoff/v)
  t.regex(frame, /Resonance/v)
  t.regex(frame, /C2/v)
  app.unmount()
})

test('keys typed reach the machine', async (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  await delay(20)
  app.stdin.write('=')
  await delay(20)
  t.is(machine.bank.tempo, 121)
  app.stdin.write('?')
  await delay(20)
  t.regex(strip(app.lastFrame()), /cutoff down \/ up/v)
  app.unmount()
})

test('a notice shows at start', (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} notice="Sound: no player" />)
  t.regex(strip(app.lastFrame()), /Sound: no player/v)
  app.unmount()
})

test('cells, rows and step text', (t) => {
  const pattern = line('c#2! .')
  t.is(cellText(pattern.steps[0]!), 'C#2')
  t.is(cellText(pattern.steps[1]!), '·  ')
  t.is(rowWidth(16), 67)
  t.is(stepText(0, pattern.steps[0]!), 'step 1: C#2, accent')
  t.is(stepText(1, pattern.steps[1]!), 'step 2: rest')
})

test('the layout drops the contour, then gaps, then pages the steps', (t) => {
  const base = { length: 16, perRow: 16, focus: 0 }
  t.like(screenLayout({ ...base, height: 30 }), { contour: true, gaps: true })
  t.like(screenLayout({ ...base, height: 19 }), { contour: false, gaps: true })
  t.like(screenLayout({ ...base, height: 14 }), { contour: false, gaps: false })
  const paged = screenLayout({ length: 32, perRow: 8, focus: 20, height: 20 })
  t.deepEqual(paged, { gaps: false, contour: false, first: 0, count: 24 })
  t.is(screenLayout({ length: 32, perRow: 8, focus: 26, height: 20 }).first, 24)
})

test('the contour rises with the notes', (t) => {
  const lines = contourLines(line('c2 . c3'), 2)
  t.is(lines.length, 2)
  t.is(lines[0]![2], '█')
  t.is(lines[0]![0], ' ')
  t.is(lines[1]![1], '·')
})

test('knob bars fill in eighths', (t) => {
  t.is(knobBar(0, 4), '····')
  t.is(knobBar(1, 4), '████')
  t.is(knobBar(0.5, 4), '██··')
  t.is(knobBar(DEFAULT_SOUND.cutoff, 10).length, 10)
})
