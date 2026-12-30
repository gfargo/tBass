import { once } from 'node:events'
import test from 'ava'
import { detectPitch } from '@gfargo/tsoundkit/instrument'
import type { JamButton } from '@gfargo/tsoundkit/jam'
import {
  MidiInput,
  type MidiInputEvent,
  type MidiInputListener,
} from '@gfargo/tsoundkit/midi-input'
import { delay, eventually, keyPress, plain } from '@gfargo/tsoundkit/testing'
import { render } from 'ink-testing-library'
import React from 'react'
import { createBank } from '../bank.js'
import { emptyPattern, foldNote } from '../pattern.js'
import App, { headerParts } from '../ui/app.js'
import { ACCENT_VELOCITY, midiAction, MIDI_PARTS } from '../midi.js'
import { KNOBS } from '../sound.js'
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
  const { soloDown, noteUp } = engine
  engine.soloDown = (note, accent, frame) => {
    played.push(`on ${note}${accent ? '!' : ''}`)
    soloDown.call(engine, note, accent, frame)
  }

  engine.noteUp = (note, frame) => {
    played.push(`off ${note}`)
    noteUp.call(engine, note, frame)
  }

  let suspends = 0
  const shell = new EventTarget()
  const controls = new Controls({
    machine,
    async onSuspend() {
      suspends++
      await once(shell, 'fg')
    },
  })
  return {
    ...made,
    played,
    controls,
    suspends: () => suspends,
    wake() {
      shell.dispatchEvent(new Event('fg'))
    },
  }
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

/**
The events the device on `port` sends for `messages`, as tBass listens to
them with the `midi` setting `want`.
*/
const heard = (
  port: string,
  messages: ReadonlyArray<readonly number[]>,
  want?: string
): MidiInputEvent[] => {
  let send: ((bytes: number[]) => void) | undefined
  class Input {
    getPortCount() {
      return 1
    }

    getPortName() {
      return port
    }

    openPort() {
      // Only listened to.
    }

    destroy() {
      // Nothing to close.
    }

    on(_event: 'message', listener: (time: number, bytes: number[]) => void) {
      send = (bytes) => {
        listener(0, bytes)
      }
    }
  }

  const input = new MidiInput({ Input }, { want, only: MIDI_PARTS })
  const events: MidiInputEvent[] = []
  input.listen({
    event(event) {
      events.push(event)
    },
  })
  for (const bytes of messages) {
    send?.([...bytes])
  }

  input.close()
  return events
}

const LAUNCHKEY = 'Launchkey MK3 49 LKMK3 MIDI Out'

test('drum pads play only when the setting asks for them', (t) => {
  const notes = (port: string, want?: string) => {
    const { controls, played } = setup()
    // A pad, then a key.
    for (const event of heard(
      port,
      [
        [0x99, 38, 100],
        [0x89, 38, 0],
        [0x90, 40, 100],
        [0x80, 40, 0],
      ],
      want
    )) {
      controls.handleMidi(event)
    }

    return played.filter((each) => each.startsWith('on'))
  }

  for (const port of [LAUNCHKEY, 'Some Keyboard']) {
    t.deepEqual(notes(port), ['on 40'])
    t.deepEqual(notes(port, 'auto:keys+pads'), ['on 38', 'on 40'])
  }
})

test("a known controller's first knobs turn the ones on the screen, in order", (t) => {
  const { controls, machine } = setup()
  const { sound } = machine.bank
  // The knobs of a Launchkey MK3 send 21 to 28, from the left.
  for (const [index, knob] of KNOBS.entries()) {
    for (const event of heard(LAUNCHKEY, [[0xb0, 21 + index, 127]])) {
      controls.handleMidi(event)
    }

    t.is(machine.bank.sound[knob], 1, knob)
  }

  const turned = machine.bank.sound
  t.is(turned.wave, sound.wave)
  for (const event of heard(LAUNCHKEY, [
    [0xb0, 26, 0],
    [0xb0, 27, 0],
    [0xb0, 28, 0],
  ])) {
    controls.handleMidi(event)
  }

  t.is(machine.bank.sound, turned)
})

test('its faders, buttons and wheels turn nothing, even on 71 and 74', (t) => {
  const { controls, machine } = setup()
  const { sound } = machine.bank
  const messages = [
    [0xb0, 71, 127],
    [0xb0, 74, 127],
    [0xb0, 1, 127],
    [0xe0, 0, 127],
    [0xbf, 115, 127],
  ]
  for (const want of [undefined, 'auto:keys+knobs+faders+buttons']) {
    for (const event of heard(LAUNCHKEY, messages, want)) {
      controls.handleMidi(event)
    }
  }

  t.is(machine.bank.sound, sound)
})

test('a MIDI key plays, with an accent only when struck hard', (t) => {
  const { controls, played, engine, advance } = setup()
  controls.handleMidi(on(40, ACCENT_VELOCITY))
  advance(0.05)
  t.true(engine.solo.sounding)
  controls.handleMidi(off(40))
  advance(0.5)
  t.false(engine.solo.sounding)
  controls.handleMidi(on(96, ACCENT_VELOCITY + 1))
  controls.handleMidi(off(96))
  t.deepEqual(played, ['on 40', 'off 40', 'on 72!', 'off 72'])
})

test('a new key takes over, and letting it go goes back to the first', (t) => {
  const { controls, engine, advance } = setup()
  controls.handleMidi(on(36))
  controls.handleMidi(on(40))
  controls.handleMidi(off(36))
  advance(0.3)
  t.true(engine.solo.sounding)
  controls.handleMidi(on(36))
  controls.handleMidi(off(36))
  advance(0.5)
  t.true(engine.solo.sounding, '40 is still held')
  controls.handleMidi(off(40))
  advance(0.5)
  t.false(engine.solo.sounding)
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
  t.false(engine.solo.sounding)
  const before = played.length
  controls.handleMidi(off(36))
  t.is(played.length, before)
  controls.handleMidi(on(38))
  controls.handle(press('z', { ctrl: true }))
  t.is(suspends(), 1)
  t.is(played.at(-1), 'off 38')
})

test('what was played while suspended is left out when tBass is back', async (t) => {
  const { controls, machine, played, wake } = setup()
  controls.handle(press("'"))
  controls.handle(press('z', { ctrl: true }))
  controls.handleMidi(on(40))
  controls.handleMidi(off(40))
  wake()
  await delay(0)
  // Still coming in just after.
  controls.handleMidi(on(41))
  controls.handleMidi(off(41))
  t.deepEqual(played, [])
  t.true(
    await eventually(() => {
      controls.handleMidi(on(43))
      controls.handleMidi(off(43))
      return machine.pattern.steps[0]!.on
    })
  )
  t.is(machine.pattern.steps[0]!.note, 43)
  controls.dispose()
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

test('on an unknown device 74 and 71 turn cutoff and resonance; the rest nothing', (t) => {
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

const bend = (value: number): MidiInputEvent => ({
  type: 'pitchBend',
  device: 'Keys',
  channel: 0,
  value,
})

test('the pitch wheel bends the note held, not the line', (t) => {
  const { machine, engine, output, controls } = setup()
  const pitch = () => {
    output.advance(0.2)
    const start = output.heard.length
    output.advance(0.4)
    return detectPitch(Float32Array.from(output.heard.slice(start)), 8000)?.note
  }

  controls.handleMidi(on(45))
  t.is(pitch(), 45)
  controls.handleMidi(bend(1))
  t.is(pitch(), 47)
  controls.handleMidi(bend(-0.5))
  t.is(pitch(), 44)
  controls.handleMidi(off(45))
  output.advance(0.5)
  engine.voice.noteOn(45, false)
  t.is(pitch(), 45)
  controls.dispose()
  machine.dispose()
})

test("a controller's buttons play, record and mute", (t) => {
  const { machine, controls, output, advance } = setup()
  const button = (name: JamButton) => {
    machine.pressButton(name)
  }

  button('play')
  button('play')
  t.true(machine.playing)
  button('stop')
  button('stop')
  t.false(machine.playing)

  button('record')
  t.true(machine.playing)
  t.true(machine.getState().recording)
  advance(0.05)
  controls.handleMidi(on(40))
  advance(0.1)
  controls.handleMidi(off(40))
  button('loop')
  t.true(machine.playing)
  t.false(machine.getState().recording)
  t.is(machine.pattern.steps.filter((step) => step.on).length, 1)

  button('mute')
  t.true(headerParts(machine.getState()).some((part) => part.text === 'muted'))
  advance(0.2)
  const start = output.heard.length
  advance(2.5)
  t.true(output.heard.slice(start).every((value) => value === 0))
  button('mute')
  advance(2.5)
  t.true(output.heard.slice(start).some((value) => value !== 0))

  button('undo')
  t.true(machine.pattern.steps.every((step) => !step.on))
  const { click } = machine.getState()
  button('click')
  t.is(machine.getState().click, !click)
  button('restart')
  t.true(machine.playing)
  button('stop')
  button('loop')
  t.true(machine.playing)

  const { sound } = machine.bank
  button('next')
  t.notDeepEqual(machine.bank.sound, sound)
  button('previous')
  t.deepEqual(machine.bank.sound, sound)

  button('stop')
  button('previousTrack')
  t.is(machine.bank.current, 3)
  button('nextTrack')
  t.is(machine.bank.current, 0)
  // While it plays they wait their turn, and count on from the one waiting.
  button('play')
  button('nextTrack')
  button('nextTrack')
  t.is(machine.getState().queued, 2)
  t.is(machine.bank.current, 0)
  controls.dispose()
  machine.dispose()
})

test('the header says which app the controller plays', (t) => {
  const { machine } = emptyMachine()
  const text = () =>
    headerParts(machine.getState(), undefined, Infinity, ['Keys']).map(
      (part) => part.text
    )
  t.true(text().includes('midi: Keys'))
  machine.setPlayingOn('tsynth', false)
  t.true(text().includes('midi: on tsynth'))
  machine.setPlayingOn('tbass', true)
  t.true(text().includes('midi: Keys'))
  machine.dispose()
})

test("a controller's button calls off a question", (t) => {
  const { controls, machine } = setup()
  controls.handle(keyPress('.'))
  controls.handle(keyPress('\\'))
  t.regex(machine.getState().message ?? '', /again to clear/v)
  for (const event of heard(
    LAUNCHKEY,
    [[0xbf, 118, 127]],
    'auto:keys+buttons'
  )) {
    controls.handleMidi(event)
  }

  t.notRegex(machine.getState().message ?? '', /again to clear/v)
  t.true(machine.pattern.steps[0]!.on)
})
