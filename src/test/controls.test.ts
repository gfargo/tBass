import test from 'ava'
import type { KeyPress } from '@gfargo/tsoundkit/keys'
import { createBank } from '../bank.js'
import { emptyPattern } from '../pattern.js'
import { Controls } from '../ui/controls.js'
import { makeMachine } from './helpers.js'

const press = (char: string, change: Partial<KeyPress> = {}): KeyPress => ({
  char,
  name: undefined,
  shift: false,
  ctrl: false,
  meta: false,
  type: 'press',
  ...change,
})

const setup = (onExport: () => string | Promise<string> = () => 'exported') => {
  const base = createBank()
  const bank = { ...base, patterns: base.patterns.map(() => emptyPattern()) }
  const { machine, engine } = makeMachine(bank)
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
    controls,
    quits: () => quit,
    suspends: () => suspend,
  }
}

test('note keys write notes, Shift for an accent', (t) => {
  const { machine, controls } = setup()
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
  t.is(machine.bank.current, 3)
  controls.handle(press(']'))
  t.is(machine.keyNote(0), 48)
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
  t.is(machine.getState().message, 'Cleared pattern 1')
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
  const { machine, controls } = setup(async () => exported.promise)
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
