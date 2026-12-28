import test from 'ava'
import type {
  MidiInputEvent,
  MidiInputListener,
} from '@gfargo/tsoundkit/midi-input'
import { delay, eventually, keyPress, plain } from '@gfargo/tsoundkit/testing'
import { render } from 'ink-testing-library'
import React from 'react'
import { createBank } from '../bank.js'
import { emptyPattern, foldNote } from '../pattern.js'
import App from '../ui/app.js'
import { ACCENT_VELOCITY, midiAction } from '../midi.js'
import { Controls } from '../ui/controls.js'
import { makeMachine } from './helpers.js'

const from = (note: number) => ({
  device: 'Keys',
  channel: 0,
  key: `midi 0 0 ${note}`,
  note,
})
const on = (note: number, velocity = 80): MidiInputEvent => ({
  type: 'noteOn',
  ...from(note),
  velocity,
})
const off = (note: number): MidiInputEvent => ({
  type: 'noteOff',
  ...from(note),
})
const control = (controller: number, value: number): MidiInputEvent => ({
  type: 'control',
  device: 'Keys',
  channel: 0,
  controller,
  value,
})
const press = (char: string, change = {}) =>
  keyPress(char, { type: 'press', ...change })

const emptyMachine = () => {
  const base = createBank()
  const bank = { ...base, patterns: base.patterns.map(() => emptyPattern()) }
  return makeMachine(bank, { countIn: 0 })
}

/**
Controls on an empty bank, with every note the engine is asked for.
*/
const setup = () => {
  const made = emptyMachine()
  const { machine, engine } = made
  const played: string[] = []
  const { noteDown, noteUp } = engine
  engine.noteDown = (note, accent, frame) => {
    played.push(`on ${note}${accent ? '!' : ''}`)
    noteDown.call(engine, note, accent, frame)
  }

  engine.noteUp = (note, frame) => {
    played.push(`off ${note}`)
    noteUp.call(engine, note, frame)
  }

  let suspends = 0
  const controls = new Controls({
    machine,
    onSuspend() {
      suspends++
    },
  })
  return { ...made, played, controls, suspends: () => suspends }
}

/**
A MIDI keyboard for the app, plugged in from the start or later.
*/
const fakeMidi = (...plugged: string[]) => {
  const devices = [...plugged]
  let listener: MidiInputListener | undefined
  return {
    midi: {
      devices,
      listen(next: MidiInputListener) {
        listener = next
        return () => {
          listener = undefined
        }
      },
    },
    listening: () => listener !== undefined,
    send(event: MidiInputEvent) {
      listener?.event?.(event)
    },
    plugIn(name: string) {
      devices.push(name)
      listener?.devices?.({ connected: [name], gone: [] })
    },
    pullOut(name: string) {
      devices.splice(devices.indexOf(name), 1)
      listener?.devices?.({ connected: [], gone: [name] })
    },
    fail(text: string) {
      listener?.problem?.(text)
    },
  }
}

test('notes past what a step holds play in the nearest octave there', (t) => {
  t.deepEqual(
    [0, 15, 16, 36, 72, 73, 84, 85, 127].map((note) => foldNote(note)),
    [24, 27, 16, 36, 72, 61, 72, 61, 67]
  )
})

test('every key of a 49-key keyboard plays its own note name', (t) => {
  for (let note = 36; note <= 84; note++) {
    const action = midiAction(on(note))
    const played = action?.type === 'play' ? action.note : -1
    t.is(played, note <= 72 ? note : note - 12)
  }
})

test('drum pads, on channel 10, are not bass notes', (t) => {
  const { controls, played } = setup()
  const pad = { ...from(36), channel: 9, key: 'midi 0 9 36' }
  controls.handleMidi(on(36))
  controls.handleMidi({ type: 'noteOn', ...pad, velocity: 127 })
  controls.handleMidi({ type: 'noteOff', ...pad })
  t.deepEqual(played, ['on 36'])
})

test('a MIDI key plays, with an accent only when struck hard', (t) => {
  const { controls, played, engine, advance } = setup()
  controls.handleMidi(on(40, ACCENT_VELOCITY))
  advance(0.05)
  t.true(engine.voice.sounding)
  controls.handleMidi(off(40))
  advance(0.5)
  t.false(engine.voice.sounding)
  controls.handleMidi(on(96, ACCENT_VELOCITY + 1))
  controls.handleMidi(off(96))
  t.deepEqual(played, ['on 40', 'off 40', 'on 72!', 'off 72'])
})

test('a new key takes over, and letting go does not go back to the first', (t) => {
  const { controls, engine, advance } = setup()
  controls.handleMidi(on(36))
  controls.handleMidi(on(40))
  controls.handleMidi(off(36))
  advance(0.3)
  t.true(engine.voice.sounding)
  controls.handleMidi(on(36))
  controls.handleMidi(off(36))
  advance(0.5)
  t.false(engine.voice.sounding)
})

test('a note held on both keyboards ends when both let go', (t) => {
  const { controls, played } = setup()
  controls.handleMidi(on(36))
  controls.handle(press('z'))
  controls.handleMidi(off(36))
  t.false(played.includes('off 36'))
  controls.handle(press('z', { type: 'release' }))
  t.is(played.at(-1), 'off 36')
})

test('stopped, it writes nothing until step entry, as the note keys', (t) => {
  const { controls, machine } = setup()
  controls.handleMidi(on(40))
  controls.handleMidi(off(40))
  t.false(machine.pattern.steps[0]!.on)
  controls.handle(press("'"))
  controls.handleMidi(on(88, 120))
  controls.handleMidi(off(88))
  t.like(machine.pattern.steps[0], { on: true, note: 64, accent: true })
  t.is(machine.getState().cursor, 1)
})

test('recording, its notes land on the step heard', (t) => {
  const { controls, machine, engine, advance } = setup()
  machine.toggleRecord()
  // Just into step 3.
  advance((engine.stepFrames * 2.1) / engine.sampleRate)
  controls.handleMidi(on(43, 110))
  controls.handleMidi(off(43))
  t.like(machine.pattern.steps[2], { on: true, note: 43, accent: true })
  t.is(machine.pattern.steps.filter((step) => step.on).length, 1)
})

test('Esc and suspending let go of its keys, and a late release is nothing', (t) => {
  const { controls, played, engine, advance, suspends } = setup()
  controls.handleMidi(on(36))
  advance(0.05)
  controls.handle(press('', { name: 'escape' }))
  t.is(played.at(-1), 'off 36')
  advance(0.5)
  t.false(engine.voice.sounding)
  const before = played.length
  controls.handleMidi(off(36))
  t.is(played.length, before)
  controls.handleMidi(on(38))
  controls.handle(press('z', { ctrl: true }))
  t.is(suspends(), 1)
  t.is(played.at(-1), 'off 38')
})

test('with the help open or no room it sounds but changes nothing', (t) => {
  const { controls, machine, played } = setup()
  const { cutoff } = machine.bank.sound
  controls.handle(press("'"))
  controls.handleMidi(on(36), { tooSmall: true })
  controls.handleMidi(off(36), { tooSmall: true })
  controls.handleMidi(control(74, 127), { tooSmall: true })
  controls.handle(press('/', { shift: true }))
  controls.handleMidi(on(38))
  controls.handleMidi(off(38))
  controls.handleMidi(control(74, 127))
  t.deepEqual(played, ['on 36', 'off 36', 'on 38', 'off 38'])
  t.false(machine.pattern.steps[0]!.on)
  t.is(machine.bank.sound.cutoff, cutoff)
})

test('controllers 74 and 71 turn cutoff and resonance; the rest do nothing', (t) => {
  const { controls, machine, played } = setup()
  controls.handleMidi(control(74, 127))
  controls.handleMidi(control(71, 0))
  t.is(machine.bank.sound.cutoff, 1)
  t.is(machine.bank.sound.resonance, 0)
  const { sound } = machine.bank
  controls.handleMidi(control(1, 64))
  controls.handleMidi({ type: 'pedal', down: true })
  controls.handleMidi({
    type: 'pitchBend',
    device: 'Keys',
    channel: 0,
    value: 1,
  })
  t.is(machine.bank.sound, sound)
  t.deepEqual(played, [])
})

test('a MIDI note calls off a question waiting, as any key does', (t) => {
  const { controls, machine } = setup()
  machine.toggleStep()
  controls.handle(press('\\'))
  controls.handleMidi(on(36))
  controls.handle(press('\\'))
  t.true(machine.pattern.steps[0]!.on)
  controls.dispose()
})

test('the header names it, plugged in or out while playing', async (t) => {
  const { machine } = emptyMachine()
  const keyboard = fakeMidi()
  const app = render(<App machine={machine} midi={keyboard.midi} />)
  const frame = () => plain(app.lastFrame())
  t.true(await eventually(() => keyboard.listening()))
  t.notRegex(frame(), /midi/v)
  keyboard.fail("Can't open KeyStep 37")
  t.true(await eventually(() => frame().includes("! Can't open KeyStep 37")))
  keyboard.plugIn('KeyStep 37')
  t.true(await eventually(() => frame().includes('midi: KeyStep 37')))
  t.regex(frame(), /KeyStep 37 connected/v)
  t.deepEqual(machine.messages.recall(), [])
  keyboard.pullOut('KeyStep 37')
  t.true(await eventually(() => !frame().includes('midi: KeyStep 37')))
  t.regex(frame(), /KeyStep 37 unplugged/v)
  app.unmount()
  t.true(await eventually(() => !keyboard.listening()))
})

test('the app plays from it, and the help says what it does', async (t) => {
  const { machine } = emptyMachine()
  const keyboard = fakeMidi('KeyStep 37')
  const app = render(<App machine={machine} midi={keyboard.midi} />)
  t.true(await eventually(() => keyboard.listening()))
  machine.toggleStepEntry()
  keyboard.send(on(43, 127))
  keyboard.send(off(43))
  t.like(machine.pattern.steps[0], { on: true, note: 43, accent: true })
  await delay(20)
  app.stdin.write('?')
  let seen = ''
  for (let page = 0; page < 5; page++) {
    // eslint-disable-next-line no-await-in-loop
    await delay(40)
    seen += plain(app.lastFrame())
    app.stdin.write('\u{1B}[6~')
  }

  t.regex(seen, /MIDI: KeyStep 37 plays the bass/v)
  app.unmount()
})
