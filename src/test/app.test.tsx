import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import { createBank, line } from '../bank.js'
import { DEFAULT_SOUND } from '../sound.js'
import App, { helpFooter, screenLayout, stepText } from '../ui/app.js'
import { pickerWindow } from '../ui/picker.js'
import { cellText, contourLines, rowWidth } from '../ui/grid.js'
import { knobBar } from '../ui/knobs.js'
import { makeMachine, sampleFolder, saveToneSet } from './helpers.js'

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

test('K lists the sample sets, and the wave row names the one in use', async (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  saveToneSet(directory, 'chop', [undefined, undefined], { kind: 'hits' })
  const { machine } = makeMachine(createBank(), { sampleDirectory: directory })
  const app = render(<App machine={machine} />)
  await delay(20)
  t.regex(strip(app.lastFrame()), /sample \(K picks a set\)/v)
  app.stdin.write('k')
  await delay(20)
  const list = strip(app.lastFrame())
  t.regex(list, /Sample sets/v)
  t.regex(list, /hum\s+instrument, 1 slice, at A2/v)
  t.regex(list, /chop\s+hits, 2 slices/v)
  t.regex(list, /pitched.+keys/v)
  t.regex(list, /Enter play/v)
  app.stdin.write('\r')
  await delay(20)
  const frame = strip(app.lastFrame())
  t.regex(frame, /sample "hum"/v)
  t.regex(frame, /Sample set "hum": pitched from A2/v)
  app.unmount()
  machine.dispose()
})

test('the step line says when the set does not reach a note', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'high', [72])
  const bank = {
    ...createBank(),
    patterns: [line('c1'), ...createBank().patterns.slice(1)],
  }
  const { machine } = makeMachine(bank, { sampleDirectory: directory })
  machine.pickSampleSet('high')
  const app = render(<App machine={machine} />)
  t.regex(
    strip(app.lastFrame()),
    /step 1: C1 \(the sample set doesn't reach it\)/v
  )
  app.unmount()
  machine.dispose()
})

test('the picker shows the sets around the one picked', (t) => {
  t.deepEqual(pickerWindow(3, 2, 10), { first: 0, count: 3 })
  t.deepEqual(pickerWindow(20, 0, 5), { first: 0, count: 5 })
  t.deepEqual(pickerWindow(20, 10, 5), { first: 8, count: 5 })
  t.deepEqual(pickerWindow(20, 19, 5), { first: 15, count: 5 })
})

test('REC shows after the tempo, as in tDrums', async (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  t.false(strip(app.lastFrame()).includes('REC'))
  machine.toggleRecord()
  await delay(20)
  t.regex(strip(app.lastFrame()), /120 BPM {2}● REC/v)
  app.unmount()
})

test('the header counts the beats in before recording', async (t) => {
  const { machine, advance } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  machine.toggleRecord()
  await delay(20)
  t.regex(strip(app.lastFrame()), /120 BPM {2}● REC {2}count-in 4/v)
  advance(1.6)
  await delay(20)
  t.regex(strip(app.lastFrame()), /count-in 1/v)
  advance(0.5)
  await delay(20)
  t.false(strip(app.lastFrame()).includes('count-in'))
  t.regex(strip(app.lastFrame()), /● REC/v)
  app.unmount()
})

test('in a narrow window the count-in shows without REC, so it fits', async (t) => {
  const { machine } = makeMachine({ ...createBank(), tempo: 120.5 })
  const app = render(<App machine={machine} />)
  // Ink's test output is 100 columns: draw the header at the floor's width.
  const { stdout } = app
  Object.defineProperty(stdout, 'columns', { value: 46 })
  stdout.emit('resize')
  machine.toggleRecord()
  await delay(20)
  const header = strip(app.lastFrame()).split('\n', 1)[0]!
  t.regex(header, /120\.5 BPM {2}count-in 4/v)
  t.false(header.includes('REC'))
  app.unmount()
})

test('the header says when no player was found', async (t) => {
  const { machine, output } = makeMachine(createBank())
  t.is(machine.getState().sound, 'test')
  output.noPlayer = true
  machine.changed()
  t.is(machine.getState().sound, 'no player found (see --help)')
  const app = render(<App machine={machine} />)
  await delay(20)
  t.regex(strip(app.lastFrame()), /sound: no player found/v)
  app.unmount()
})

test('the footer names the page keys only when the help has pages', (t) => {
  t.is(helpFooter(1, 98), '? or Esc closes help')
  t.is(helpFooter(3, 44), 'PgUp PgDn turn pages  ? or Esc closes help')
  t.regex(helpFooter(undefined, 98), /Space play {2}Enter rec/v)
  t.is(helpFooter(undefined, 40), 'Space play  Enter rec  ? help')
})

test('with the help open the footer says how to close it', async (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  await delay(20)
  t.regex(strip(app.lastFrame()), /Ctrl\+C quit/v)
  app.stdin.write('?')
  await delay(20)
  const frame = strip(app.lastFrame())
  t.regex(frame, /\? or Esc closes help/v)
  t.false(frame.includes('Ctrl+C quit'))
  app.unmount()
})
