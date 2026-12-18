import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import type { KeyPress } from '@gfargo/tsoundkit/keys'
import { createBank } from '../bank.js'
import { emptyPattern } from '../pattern.js'
import { Controls } from '../ui/controls.js'
import { makeMachine, rms, sampleFolder, saveToneSet } from './helpers.js'

const press = (char: string, change: Partial<KeyPress> = {}): KeyPress => ({
  char,
  name: undefined,
  shift: false,
  ctrl: false,
  meta: false,
  type: 'press',
  ...change,
})

const setup = ({
  sampleDirectory,
  onExport = () => 'exported',
}: {
  sampleDirectory?: string
  onExport?: () => string | Promise<string>
} = {}) => {
  const base = createBank()
  const bank = { ...base, patterns: base.patterns.map(() => emptyPattern()) }
  const { machine, engine, output } = makeMachine(bank, { sampleDirectory })
  let quit = 0
  let suspend = 0
  const controls = new Controls({
    machine,
    onQuit() {
      quit++
    },
    onSuspend() {
      suspend++
    },
    onExport,
  })
  return {
    machine,
    engine,
    output,
    controls,
    quits: () => quit,
    suspends: () => suspend,
  }
}

test("stopped, note keys only play until ' turns on step entry", (t) => {
  const { machine, controls } = setup()
  controls.handle(press('z'))
  controls.handle(press('z', { type: 'release' }))
  t.false(machine.pattern.steps[0]!.on)
  controls.handle(press("'"))
  controls.handle(press("'", { type: 'repeat' }))
  t.true(machine.stepEntry)
  controls.handle(press("'"))
  t.false(machine.stepEntry)
})

test('in step entry note keys write notes, Shift for an accent', (t) => {
  const { machine, controls } = setup()
  controls.handle(press("'"))
  controls.handle(press('z', { shift: true }))
  controls.handle(press('z', { type: 'release' }))
  controls.handle(press('g'))
  controls.handle(press('g', { type: 'release' }))
  t.deepEqual(machine.pattern.steps[0], {
    on: true,
    note: 36,
    accent: true,
    slide: false,
  })
  t.is(machine.pattern.steps[1]!.note, 42)
  t.false(machine.pattern.steps[1]!.accent)
})

test('a knob key turns on each press and repeat, so holding sweeps', (t) => {
  const { machine, controls } = setup()
  const before = machine.bank.sound.cutoff
  controls.handle(press('w'))
  controls.handle(press('w', { type: 'repeat' }))
  controls.handle(press('w', { type: 'repeat' }))
  t.is(Math.round((machine.bank.sound.cutoff - before) * 100), 6)
  controls.handle(press('q', { shift: true }))
  t.is(Math.round((machine.bank.sound.cutoff - before) * 100), -4)
})

test('toggles act once per press, not on repeats', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('.'))
  controls.handle(press('.', { type: 'repeat' }))
  t.true(machine.pattern.steps[0]!.on)
  controls.handle(press(','))
  controls.handle(press(';'))
  t.true(machine.pattern.steps[0]!.accent)
  t.true(machine.pattern.steps[0]!.slide)
})

test('arrows move the cursor and change the pitch', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('', { name: 'right', shift: true }))
  t.is(machine.getState().cursor, 4)
  controls.handle(press('', { name: 'left' }))
  t.is(machine.getState().cursor, 3)
  controls.handle(press('', { name: 'up', shift: true }))
  t.is(machine.pattern.steps[3]!.note, 48)
})

test('number keys pick and copy patterns; brackets move the octave', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('2'))
  t.is(machine.bank.current, 1)
  controls.handle(press('4', { shift: true }))
  t.is(machine.bank.current, 1)
  controls.handle(press('4'))
  t.is(machine.bank.current, 3)
  controls.handle(press(']'))
  t.is(machine.keyNote(0), 48)
  controls.handle(press("'"))
  controls.handle(press('z'))
  t.is(machine.pattern.steps[0]!.note, 48)
  controls.handle(press(']', { shift: true }))
  t.is(machine.pattern.steps[0]!.note, 49)
})

test('the shared keys: play, help and quit', (t) => {
  const { machine, controls, quits } = setup()
  controls.handle(press('', { name: 'space' }))
  t.true(machine.playing)
  controls.handle(press('/', { shift: true }))
  t.true(controls.getState().showHelp)
  // With help open, keys don't reach the pattern.
  controls.handle(press('.'))
  t.false(machine.pattern.steps[0]!.on)
  controls.handle(press('', { name: 'escape' }))
  t.false(controls.getState().showHelp)
  controls.handle(press('c', { ctrl: true }))
  t.is(quits(), 1)
})

test('the export key reports what it saved', async (t) => {
  const { machine, controls } = setup()
  controls.handle(press('9'))
  await new Promise((resolve) => {
    setTimeout(resolve, 10)
  })
  t.is(machine.getState().message, 'exported')
})

test('` opens the sample set picker; Enter plays the set picked', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hits', [undefined], { kind: 'hits' })
  saveToneSet(directory, 'hum', [45])
  saveToneSet(directory, 'row', [36, 38])
  const { machine, engine, controls, quits } = setup({
    sampleDirectory: directory,
  })
  controls.handle(press("'"))
  // K opened it before; it does nothing now.
  controls.handle(press('k'))
  t.is(controls.getState().picker, undefined)
  controls.handle(press('`'))
  const picker = controls.getState().picker!
  t.deepEqual(
    picker.sets.map((set) => set.kind),
    ['instrument', 'instrument', 'hits']
  )
  t.is(picker.index, 0)
  t.is(picker.mode, 'pitched')
  t.is(picker.directory, directory)
  // The arrows stop at the ends of the list, held or not; note keys and
  // Enter's recording don't reach the pattern while it's open.
  controls.handle(press('', { name: 'up' }))
  t.is(controls.getState().picker!.index, 0)
  for (let at = 0; at < 4; at++) {
    controls.handle(press('', { name: 'down', type: 'repeat' }))
  }

  t.is(controls.getState().picker!.index, 2)
  const row = picker.sets.findIndex((set) => set.name === 'row')
  while (controls.getState().picker!.index > row) {
    controls.handle(press('', { name: 'up' }))
  }

  // Tab changes how the set plays, Shift+Tab back.
  controls.handle(press('', { name: 'tab' }))
  t.is(controls.getState().picker!.mode, 'keys')
  controls.handle(press('', { name: 'tab', shift: true }))
  t.is(controls.getState().picker!.mode, 'pitched')
  controls.handle(press('', { name: 'tab' }))
  controls.handle(press('z'))
  t.false(machine.pattern.steps[0]!.on)
  controls.handle(press('', { name: 'return' }))
  t.is(controls.getState().picker, undefined)
  t.false(machine.getState().recording)
  t.deepEqual(machine.bank.sound.sample, { set: 'row', mode: 'keys' })
  t.is(machine.bank.sound.wave, 'sample')
  t.is(engine.voice.source?.name, 'row')
  // Opened again, it starts on the set in use, as it plays.
  controls.handle(press('`'))
  t.like(controls.getState().picker, { index: row, mode: 'keys' })
  controls.handle(press('', { name: 'escape' }))
  t.is(controls.getState().picker, undefined)
  // ` closes it too, and a held ` doesn't open it again.
  controls.handle(press('`'))
  controls.handle(press('`'))
  t.is(controls.getState().picker, undefined)
  controls.handle(press('`', { type: 'repeat' }))
  t.is(controls.getState().picker, undefined)
  controls.handle(press('`'))
  controls.handle(press('c', { ctrl: true }))
  t.is(quits(), 1)
  controls.dispose()
  machine.dispose()
})

test('a set that will not load is marked, and the picker stays open', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  saveToneSet(directory, 'broken', [40])
  const { machine, controls } = setup({ sampleDirectory: directory })
  controls.handle(press('`'))
  const { sets } = controls.getState().picker!
  const broken = sets.findIndex((set) => set.name === 'broken')
  fs.writeFileSync(path.join(directory, 'broken', '01.wav'), 'not a wave')
  while (controls.getState().picker!.index < broken) {
    controls.handle(press('', { name: 'down' }))
  }

  while (controls.getState().picker!.index > broken) {
    controls.handle(press('', { name: 'up' }))
  }

  controls.handle(press('', { name: 'return' }))
  const picker = controls.getState().picker!
  t.truthy(picker)
  t.regex(picker.problems['broken'] ?? '', /\S/v)
  t.is(machine.bank.sound.sample, undefined)
  t.regex(
    machine.getState().message ?? '',
    /Couldn't load the sample set "broken"/v
  )
  // Another set still loads.
  const hum = sets.findIndex((set) => set.name === 'hum')
  controls.handle(press('', { name: hum < broken ? 'up' : 'down' }))
  controls.handle(press('', { name: 'return' }))
  t.is(controls.getState().picker, undefined)
  t.deepEqual(machine.bank.sound.sample, { set: 'hum', mode: 'pitched' })
  controls.dispose()
  machine.dispose()
})

test('a note key let go with the picker or the help open ends its note', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  for (const open of [press('`'), press('/')]) {
    const { machine, engine, output, controls } = setup({
      sampleDirectory: directory,
    })
    // The terminal reports key releases.
    controls.handle(press('x'))
    controls.handle(press('x', { type: 'release' }))
    controls.handle(press('z'))
    output.advance(0.1)
    controls.handle(open)
    controls.handle(press('z', { type: 'release' }))
    controls.handle(press('', { name: 'escape' }))
    output.heard = []
    output.advance(3)
    t.false(engine.voice.sounding, open.char)
    t.true(rms(output.heard, output.heard.length - 800) < 0.001, open.char)
    machine.dispose()
    controls.dispose()
  }
})

test('` with no sets saved shows where it looked', (t) => {
  const directory = sampleFolder()
  const { controls } = setup({ sampleDirectory: directory })
  controls.handle(press('`'))
  t.like(controls.getState().picker, { sets: [], directory })
  // Enter has nothing to play, so it closes.
  controls.handle(press('', { name: 'return' }))
  t.is(controls.getState().picker, undefined)
  controls.dispose()
})

test('/ opens the help too, and Ctrl+Z suspends with the help open', (t) => {
  const { controls, suspends } = setup()
  controls.handle(press('/'))
  t.true(controls.getState().showHelp)
  controls.handle(press('z', { ctrl: true }))
  t.is(suspends(), 1)
  t.true(controls.getState().showHelp)
  controls.handle(press('/'))
  t.false(controls.getState().showHelp)
})

test('\\ asks before it clears the pattern', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('\\'))
  t.is(machine.getState().message, 'Pattern 1 is empty already')
  controls.handle(press('.'))
  controls.handle(press('\\'))
  t.true(machine.pattern.steps[0]!.on)
  t.is(machine.getState().message, 'Press \\ again to clear pattern 1')
  // A held key's repeat doesn't count as the second press.
  controls.handle(press('\\', { type: 'repeat' }))
  t.true(machine.pattern.steps[0]!.on)
  controls.handle(press('\\'))
  t.false(machine.pattern.steps[0]!.on)
  t.is(
    machine.getState().message,
    'Cleared pattern 1 · Backspace brings it back'
  )
  controls.handle(press('', { name: 'backspace' }))
  t.true(machine.pattern.steps[0]!.on)
  t.is(
    machine.getState().message,
    'Brought back pattern 1 · Ctrl+Y clears it again'
  )
})

test("a legacy terminal's auto-repeat on \\ never clears the pattern", async (t) => {
  const { machine, controls } = setup()
  controls.handle(press('.', { type: undefined }))
  // Held down without the kitty protocol: the same key, again and again,
  // with no release between.
  controls.handle(press('\\', { type: undefined }))
  controls.handle(press('\\', { type: undefined }))
  controls.handle(press('\\', { type: undefined }))
  await new Promise((resolve) => {
    setTimeout(resolve, 300)
  })
  t.true(machine.pattern.steps[0]!.on)
})

test('another key takes the question to clear down', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('.'))
  controls.handle(press('\\'))
  t.is(machine.getState().message, 'Press \\ again to clear pattern 1')
  // TSoundKit's ConfirmTwice tests cover the 3 s timer; here, another key
  // calls the question off and takes it down.
  controls.handle(press('', { name: 'right' }))
  t.is(machine.getState().message, undefined)
})

test('Ctrl+Y brings back what Backspace took back, and turns no knob', (t) => {
  const { machine, controls } = setup()
  const knob = machine.bank.sound.envMod
  controls.handle(press('.'))
  controls.handle(press('', { name: 'backspace' }))
  t.false(machine.pattern.steps[0]!.on)
  controls.handle(press('y', { ctrl: true }))
  t.true(machine.pattern.steps[0]!.on)
  t.is(machine.getState().message, 'Brought back step 1')
  controls.handle(press('y', { ctrl: true, type: 'repeat' }))
  t.is(machine.getState().message, 'Brought back step 1')
  controls.handle(press('y', { ctrl: true }))
  t.is(machine.getState().message, 'Nothing to bring back')
  t.is(machine.bank.sound.envMod, knob)
})

test('Shift and a number ask before copying over a pattern with notes', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('.'))
  // Pattern 2 is empty: the copy goes at once.
  controls.handle(press('2', { shift: true }))
  // The copy stays on pattern 1.
  t.is(machine.bank.current, 0)
  t.true(machine.bank.patterns[1]!.steps[0]!.on)
  controls.handle(press('2'))
  controls.handle(press('', { name: 'right' }))
  controls.handle(press('.'))
  controls.handle(press('1', { shift: true }))
  t.is(machine.bank.current, 1)
  t.false(machine.bank.patterns[0]!.steps[1]!.on)
  t.is(machine.getState().message, 'Press Shift+1 again to copy over pattern 1')
  // Another number, or a repeat, isn't the second press.
  controls.handle(press('1', { shift: true, type: 'repeat' }))
  controls.handle(press('3', { shift: true }))
  t.is(machine.bank.current, 1)
  t.false(machine.bank.patterns[0]!.steps[1]!.on)
  controls.handle(press('1', { shift: true }))
  controls.handle(press('1', { shift: true }))
  t.is(machine.bank.current, 1)
  t.true(machine.bank.patterns[0]!.steps[1]!.on)
  t.is(
    machine.getState().message,
    'Copied pattern 2 to 1, Backspace takes back'
  )
  controls.handle(press('', { name: 'backspace' }))
  t.false(machine.bank.patterns[0]!.steps[1]!.on)
  t.is(machine.getState().message, 'Took back the copy over pattern 1')
})

test('another key between the two presses of \\ keeps the pattern', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('.'))
  controls.handle(press('\\'))
  controls.handle(press('', { name: 'right' }))
  t.is(machine.getState().message, undefined)
  controls.handle(press('\\'))
  t.true(machine.pattern.steps[0]!.on)
  t.is(machine.getState().message, 'Press \\ again to clear pattern 1')
})

test('the export key says when it is still exporting', async (t) => {
  const exported = Promise.withResolvers<string>()
  const { machine, controls } = setup({
    onExport: async () => exported.promise,
  })
  controls.handle(press('9'))
  t.is(machine.getState().message, 'Exporting…')
  controls.handle(press('9'))
  t.is(machine.getState().message, 'Still exporting…')
  exported.resolve('done')
  await new Promise((resolve) => {
    setTimeout(resolve, 10)
  })
  t.is(machine.getState().message, 'done')
})

test('6 and Shift+6 build the song; 7 plays it', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('7'))
  t.regex(machine.getState().message!, /song is empty/v)
  controls.handle(press('6'))
  controls.handle(press('2'))
  controls.handle(press('6'))
  controls.handle(press('6'))
  t.deepEqual(machine.bank.song, [0, 1, 1])
  controls.handle(press('6', { shift: true }))
  t.deepEqual(machine.bank.song, [0, 1])
  controls.handle(press('7'))
  t.true(machine.getState().songMode)
  t.is(machine.bank.current, 0)
  controls.handle(press('7'))
  t.false(machine.getState().songMode)
})

test('Shift+7 asks before it clears the song', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('6'))
  controls.handle(press('7', { shift: true }))
  t.is(machine.getState().message, 'Press Shift+7 again to clear the song')
  // \ between the two presses keeps the song.
  controls.handle(press('\\'))
  controls.handle(press('7', { shift: true }))
  t.deepEqual(machine.bank.song, [0])
  controls.handle(press('7', { shift: true }))
  t.deepEqual(machine.bank.song, [])
  t.is(
    machine.getState().message,
    'Cleared the song · Backspace brings it back'
  )
  controls.handle(press('', { name: 'backspace' }))
  t.deepEqual(machine.bank.song, [0])
  controls.handle(press('7', { shift: true }))
  controls.handle(press('7', { shift: true }))
  t.deepEqual(machine.bank.song, [])
  // ~ cleared it before; it does nothing now.
  controls.handle(press('6'))
  controls.handle(press('`', { shift: true }))
  controls.handle(press('`', { shift: true }))
  t.deepEqual(machine.bank.song, [0])
})

test('A changes the wave and Shift+A the starter sound', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('a'))
  t.is(machine.bank.sound.wave, 'square')
  t.is(machine.getState().message, 'Wave: square')
  controls.handle(press('a', { shift: true }))
  t.is(machine.bank.sound.wave, 'saw')
  t.regex(machine.getState().message ?? '', /^Sound: Default/v)
  controls.handle(press('a', { shift: true }))
  t.is(machine.getState().message, 'Sound: Sub')
  controls.handle(press('a', { shift: true, type: 'repeat' }))
  t.is(machine.getState().message, 'Sound: Sub')
})

test('Ctrl+Z suspends with the sample set picker open', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  const { controls, suspends } = setup({ sampleDirectory: directory })
  controls.handle(press('`'))
  controls.handle(press('z', { ctrl: true }))
  t.is(suspends(), 1)
  t.not(controls.getState().picker, undefined)
  controls.dispose()
})

test('Space during the count-in stops it and says so', (t) => {
  const { machine, controls } = setup()
  controls.handle(press('', { name: 'return' }))
  t.regex(machine.getState().message ?? '', /^Recording after a bar/v)
  controls.handle(press('', { name: 'space' }))
  t.false(machine.playing)
  t.is(machine.getState().message, 'Count-in called off')
})

test('note keys still play with the picker open, and write nothing', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  const { machine, engine, output, controls } = setup({
    sampleDirectory: directory,
  })
  controls.handle(press("'"))
  t.true(machine.stepEntry)
  controls.handle(press('`'))
  controls.handle(press('z'))
  output.advance(0.05)
  t.true(engine.voice.sounding)
  t.false(machine.pattern.steps[0]!.on)
  controls.handle(press('z', { type: 'release' }))
  t.not(controls.getState().picker, undefined)
  controls.dispose()
})
