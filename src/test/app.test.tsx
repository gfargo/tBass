import test from 'ava'
import type { fxPart } from '@gfargo/tsoundkit/header'
import { render } from 'ink-testing-library'
import React from 'react'
import { createBank, line } from '../bank.js'
import { DEFAULT_SOUND } from '../sound.js'
import App, {
  helpFooter,
  screenLayout,
  songWindow,
  stepEntryFooter,
  stepText,
} from '../ui/app.js'
import Grid, {
  cellText,
  contourLines,
  hiddenText,
  rowWidth,
} from '../ui/grid.js'
import Knobs, { knobBar } from '../ui/knobs.js'
import { makeMachine, sampleFolder, saveToneSet } from './helpers.js'

type HubState = NonNullable<Parameters<typeof fxPart>[0]>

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
  t.regex(strip(app.lastFrame()), /take back the last/v)
  app.unmount()
})

test('Ctrl+Y typed brings back what Backspace took back', async (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  const knob = machine.bank.sound.envMod
  const { on } = machine.pattern.steps[0]!
  await delay(20)
  app.stdin.write('.')
  await delay(20)
  app.stdin.write('\u{7F}')
  await delay(20)
  t.is(machine.pattern.steps[0]!.on, on)
  app.stdin.write('\u{19}')
  await delay(20)
  t.is(machine.pattern.steps[0]!.on, !on)
  t.is(machine.bank.sound.envMod, knob)
  t.regex(strip(app.lastFrame()), /Brought back step 1/v)
  app.unmount()
})

test('a problem stays through note keys until Esc, and the help keeps it', async (t) => {
  const { machine } = makeMachine(createBank())
  machine.problem('Sound: no player', 'sound')
  machine.problem('Settings: "undo" was skipped', 'start 0')
  const app = render(<App machine={machine} />)
  await delay(20)
  // One problem at a time, on one line, with "!" so it reads without
  // colour: a second never pushes the screen down.
  t.regex(strip(app.lastFrame()), /! Settings: "undo" was skipped/v)
  t.notRegex(strip(app.lastFrame()), /Sound: no player/v)
  app.stdin.write('z')
  await delay(20)
  // The once-only notice shows over the problem for its few seconds...
  t.regex(strip(app.lastFrame()), /Key releases: estimated/v)
  // ...and the problem comes back when it goes.
  machine.say(undefined)
  await delay(20)
  t.regex(strip(app.lastFrame()), /! Settings/v)
  app.stdin.write('\u{1B}')
  await delay(40)
  t.notRegex(strip(app.lastFrame()), /Settings|no player/v)
  app.stdin.write('?')
  await delay(20)
  // Both are on the help's last page.
  for (let page = 0; page < 4; page++) {
    app.stdin.write('\u{1B}[6~')
  }

  await delay(20)
  t.regex(strip(app.lastFrame()), /! Sound: no player/v)
  app.unmount()
})

test('a notice fades after a few seconds, and note keys leave it', (t) => {
  let now = 0
  const { machine } = makeMachine(createBank(), { messageClock: () => now })
  machine.say('Swing 54%')
  machine.noteDown(36, false)
  t.is(machine.message, 'Swing 54%')
  now = 4001
  t.is(machine.message, undefined)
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
})

test('the contour stays out when the steps take more than one row (#15)', async (t) => {
  // 32 steps wrap at 16 a row even in a tall window.
  t.like(screenLayout({ length: 32, perRow: 16, focus: 0, height: 60 }), {
    contour: false,
    gaps: true,
  })
  t.like(screenLayout({ length: 16, perRow: 8, focus: 0, height: 60 }), {
    contour: false,
  })
  const { machine } = makeMachine(createBank())
  machine.changeLength(16)
  const app = render(<App machine={machine} />)
  Object.defineProperties(app.stdout, {
    columns: { value: 80, configurable: true },
    rows: { value: 50, configurable: true },
  })
  app.stdout.emit('resize')
  await delay(40)
  t.notRegex(strip(app.lastFrame()).split('Cutoff', 1)[0]!, /[▁▂▃▄▅▆▇█]/v)
  app.unmount()
})

test('a small window fills the rows that fit around the step in focus', (t) => {
  const base = { length: 32, perRow: 8, height: 20 }
  // Three rows of eight fit: the last page is filled from the rows before.
  t.like(screenLayout({ ...base, focus: 29 }), { first: 8, count: 24 })
  t.like(screenLayout({ ...base, focus: 24 }), { first: 8, count: 24 })
  t.like(screenLayout({ ...base, focus: 23 }), { first: 0, count: 24 })
  // Two rows fit: pages of two rows.
  t.like(screenLayout({ ...base, height: 17, focus: 17 }), {
    first: 16,
    count: 16,
  })
})

test('the grid says which steps are out of sight', (t) => {
  t.is(hiddenText(25, 32, '↓'), 'steps 25–32 ↓')
  t.is(hiddenText(1, 8, '↑', 9), '1–8 ↑')
  t.is(hiddenText(32, 32, '↓'), 'step 32 ↓')
  const pattern = { ...line('c2 d2 e2 f2'), length: 32 }
  const frame = (first: number) =>
    strip(
      render(
        <Grid
          pattern={pattern}
          cursor={0}
          playhead={undefined}
          perRow={8}
          first={first}
          count={24}
          width={58}
        />
      ).lastFrame()
    )
  const top = frame(0)
  t.regex(top, /steps 25–32 ↓$/mv)
  t.false(top.includes('↑'))
  const bottom = frame(8)
  t.regex(bottom.split('\n', 1)[0]!, /^9 .+steps 1–8 ↑$/v)
  t.false(bottom.includes('↓'))
  // Both markers start in the same column.
  const middle = strip(
    render(
      <Grid
        pattern={pattern}
        cursor={0}
        playhead={undefined}
        perRow={8}
        first={8}
        count={16}
        width={58}
      />
    ).lastFrame()
  ).split('\n')
  t.is(middle[0]!.indexOf('steps'), middle.at(-1)!.indexOf('steps'))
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

test('` lists the sample sets, and the wave row names the one in use', async (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  saveToneSet(directory, 'chop', [undefined, undefined], { kind: 'hits' })
  const { machine } = makeMachine(createBank(), { sampleDirectory: directory })
  const app = render(<App machine={machine} />)
  await delay(20)
  t.regex(strip(app.lastFrame()), /sample \(` picks a set\)/v)
  app.stdin.write('`')
  await delay(20)
  const list = strip(app.lastFrame())
  t.regex(list, /Sample sets/v)
  t.regex(list, /hum\s+instrument, 1 slice, at A2/v)
  t.regex(list, /chop\s+hits, 2 slices/v)
  t.regex(list, /pitched.+keys/v)
  t.regex(list, /Enter load/v)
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
  t.deepEqual(machine.getState().sound, { player: 'test' })
  let app = render(<App machine={machine} />)
  await delay(20)
  // A player that works says nothing.
  t.notRegex(strip(app.lastFrame()), /sound:/v)
  app.unmount()
  output.sound = { noPlayer: true }
  machine.changed()
  t.deepEqual(machine.getState().sound, { noPlayer: true })
  app = render(<App machine={machine} />)
  await delay(20)
  t.regex(strip(app.lastFrame()), /sound: no player/v)
  app.unmount()
})

test('the header says when the sound is off, or its player failed', async (t) => {
  const { machine, output } = makeMachine(createBank())
  output.sound = { off: true }
  machine.changed()
  let app = render(<App machine={machine} />)
  await delay(20)
  t.regex(strip(app.lastFrame()), /sound: off/v)
  app.unmount()
  output.sound = { failed: true }
  machine.changed()
  app = render(<App machine={machine} />)
  await delay(20)
  t.regex(strip(app.lastFrame()), /sound: failed/v)
  app.unmount()
})

test('the header shows the link to tFx while the app sends to it', async (t) => {
  const { machine } = makeMachine(createBank())
  const listeners = new Set<(state: HubState | undefined) => void>()
  const fxSend = {
    state: undefined as HubState | undefined,
    onStateChange(listener: (state: HubState | undefined) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
  const app = render(<App machine={machine} fxSend={fxSend} />)
  await delay(20)
  t.notRegex(strip(app.lastFrame()), /tFx/v)
  fxSend.state = { type: 'state', strip: 'tbass', look: 'Dub', delay: 0 }
  for (const listener of listeners) {
    listener(fxSend.state)
  }

  await delay(20)
  t.regex(strip(app.lastFrame()), /→ tFx Dub/v)
  fxSend.state = undefined
  for (const listener of listeners) {
    listener(undefined)
  }

  await delay(20)
  t.notRegex(strip(app.lastFrame()), /tFx/v)
  app.unmount()
})

test('the footer names the page keys only when the help has pages', (t) => {
  t.is(helpFooter(1, 98), '? or Esc closes help')
  t.is(helpFooter(3, 45), '↑↓ PgUp PgDn turn pages  ? or Esc closes help')
  // Below 45 cells the page keys are left out.
  t.is(helpFooter(3, 44), '↑↓ turn pages  ? or Esc closes help')
  t.is(
    helpFooter(undefined, 98),
    'ZSXDC… notes  ←→↑↓ edit  . step  Space play  Enter rec  ? help'
  )
  t.is(helpFooter(undefined, 58), 'Space play  Enter rec  ←→↑↓ edit  ? help')
  t.is(helpFooter(undefined, 38), 'Space play  Enter rec  ? help')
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

test('the song shows after the patterns, the one playing marked', async (t) => {
  const { machine, advance } = makeMachine({
    ...createBank(),
    tempo: 120,
    song: [0, 0, 1, 2],
  })
  const app = render(<App machine={machine} />)
  let frame = strip(app.lastFrame())
  t.regex(frame, /Song 1 1 2 3 {2}7 plays it/v)
  machine.toggleSong()
  machine.play()
  advance(0.01)
  await delay(20)
  frame = strip(app.lastFrame())
  t.regex(frame, /▶ playing {2}song/v)
  t.regex(frame, /Song 1 1 2 3$/mv)
  t.notRegex(frame, /plays it/v)
  app.unmount()
})

test('a long song shows the part around the one playing', (t) => {
  t.deepEqual(songWindow(4, 0, 10), { start: 0, end: 4 })
  t.deepEqual(songWindow(20, undefined, 5), { start: 0, end: 5 })
  t.deepEqual(songWindow(20, 10, 5), { start: 8, end: 13 })
  t.deepEqual(songWindow(20, 19, 5), { start: 15, end: 20 })
})

test('the starter sound shows beside the waves when there is room', (t) => {
  const knobs = (sound = DEFAULT_SOUND, width = 98) =>
    strip(
      render(<Knobs sound={sound} filter={0} width={width} />).lastFrame()
    ).split('\n', 6)[5]!
  t.regex(knobs(), /sample \(` picks a set\) {3}Shift\+A Default$/v)
  t.regex(knobs({ ...DEFAULT_SOUND, resonance: 0.9 }), /Shift\+A your own$/v)
  t.notRegex(knobs(DEFAULT_SOUND, 58), /Shift\+A/v)
})

test('step entry shows in the header, the step line and the footer', async (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  await delay(20)
  t.regex(strip(app.lastFrame()), /■ stopped/v)
  t.regex(strip(app.lastFrame()), /keys play C2–B2/v)
  app.stdin.write("'")
  await delay(20)
  const frame = strip(app.lastFrame())
  t.regex(frame, /■ step entry/v)
  t.regex(frame, /keys write C2–B2/v)
  t.regex(frame, /ZSXDC… write a step/v)
  t.false(frame.includes('■ stopped'))
  app.unmount()
})

test('the step entry footer fits narrow windows', (t) => {
  t.is(stepEntryFooter(40), "ZSXDC… write  ' done  ? help")
  t.true(stepEntryFooter(98).startsWith('ZSXDC… write a step'))
})

const resizeTo = (
  stdout: NodeJS.EventEmitter,
  columns: number,
  rows: number
) => {
  Object.defineProperties(stdout, {
    columns: { value: columns, configurable: true },
    rows: { value: rows, configurable: true },
  })
  stdout.emit('resize')
}

/**
Wait until the frame matches, for a slow machine.
*/
const frameMatching = async (
  frame: () => string | undefined,
  pattern: RegExp
): Promise<string> => {
  for (let tries = 0; tries < 50; tries++) {
    const text = strip(frame())
    if (pattern.test(text)) {
      return text
    }

    // eslint-disable-next-line no-await-in-loop -- polling the frame
    await delay(20)
  }

  return strip(frame())
}

test('a window too small says so, and only Esc, Ctrl+Z and Ctrl+C act', async (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  await delay(20)
  resizeTo(app.stdout, 40, 12)
  let frame = await frameMatching(app.lastFrame, /bigger window/v)
  t.regex(frame, /tBass needs a bigger window/v)
  t.regex(frame, /It's 40×12; make it at least 46×20/v)
  // Stopped, it doesn't say the line keeps playing.
  t.notRegex(frame, /keeps playing/v)
  const { tempo } = machine.bank
  app.stdin.write('=')
  app.stdin.write('.')
  app.stdin.write(' ')
  await delay(60)
  t.is(machine.bank.tempo, tempo)
  t.false(machine.playing)
  machine.play()
  frame = await frameMatching(app.lastFrame, /keeps playing/v)
  t.regex(
    frame,
    /The line keeps playing\. Esc silences,\s+Ctrl\+Z suspends, Ctrl\+C quits\./v
  )
  machine.stop()
  app.unmount()
})
