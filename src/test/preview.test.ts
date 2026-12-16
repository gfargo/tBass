import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import type { KeyPress } from '@gfargo/tsoundkit/keys'
import {
  loadSetPreview,
  peakOf,
  previewClip,
} from '@gfargo/tsoundkit/sample-sets'
import { loadSliceSet } from '@gfargo/tsoundkit/slices'
import { createBank } from '../bank.js'
import { BassVoice, PLAIN_NOTE_GAIN } from '../engine/voice.js'
import { emptyPattern } from '../pattern.js'
import { DEFAULT_SOUND } from '../sound.js'
import { loadSampleSource, PREVIEW_LEVEL } from '../samples.js'
import { Controls } from '../ui/controls.js'
import { makeMachine, RATE, rms, sampleFolder, saveToneSet } from './helpers.js'

const press = (char: string, change: Partial<KeyPress> = {}): KeyPress => ({
  char,
  name: undefined,
  shift: false,
  ctrl: false,
  meta: false,
  type: 'press',
  ...change,
})

const down = press('', { name: 'down' })
const up = press('', { name: 'up' })

/**
The set the picker is on.
*/
const markedSet = (controls: Controls): string => {
  const picker = controls.getState().picker!
  return picker.sets[picker.index]!.name
}

/**
Move the picker to the set `name`.
*/
const moveTo = (controls: Controls, name: string) => {
  const { sets } = controls.getState().picker!
  const index = sets.findIndex((set) => set.name === name)
  while (controls.getState().picker!.index !== index) {
    controls.handle(controls.getState().picker!.index < index ? down : up)
  }
}

/**
Wait until `done` holds, or a second has gone by.
*/
const until = async (done: () => boolean): Promise<void> => {
  for (let tries = 0; tries < 200 && !done(); tries++) {
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => {
      setTimeout(resolve, 5)
    })
  }
}

/**
Time for a preview being read to load, and be played if it is still
wanted.
*/
const settle = async () =>
  new Promise((resolve) => {
    setTimeout(resolve, 100)
  })

/**
A machine and its keys on `directory`, or on a folder of three sets, each
a tone at its own note.
*/
const setup = (directory = sampleFolder()) => {
  if (fs.readdirSync(directory).length === 0) {
    saveToneSet(directory, 'last', [40])
    saveToneSet(directory, 'high', [60])
    saveToneSet(directory, 'low', [45])
  }

  const base = createBank()
  const bank = { ...base, patterns: base.patterns.map(() => emptyPattern()) }
  const { machine, engine, output } = makeMachine(bank, {
    sampleDirectory: directory,
  })
  const controls = new Controls({ machine })
  return { directory, machine, engine, output, controls }
}

/**
What the speakers play of the preview from now on, over `seconds`: by
default long enough for it to end.
*/
const hear = async (
  { engine, output }: ReturnType<typeof setup>,
  seconds = 1
): Promise<number[]> => {
  await until(() => engine.previewing)
  const start = output.heard.length
  output.advance(seconds)
  return output.heard.slice(start)
}

const same = (heard: readonly number[], expected: Float32Array): boolean =>
  heard.every((value, at) => Math.abs(value - (expected[at] ?? 0)) < 1e-6)

test('the preview is levelled as the voice plays the loaded set', (t) => {
  // A loaded set is turned up so its loudest slice peaks at 1 (16 times at
  // most) and a plain note leaves the voice at PLAIN_NOTE_GAIN of that.
  t.is(PREVIEW_LEVEL.level, PLAIN_NOTE_GAIN)
  t.is(PREVIEW_LEVEL.maxGain, 16 * PLAIN_NOTE_GAIN)
})

test('a preview plays as loud as a plain note of the loaded set (#50)', async (t) => {
  const directory = sampleFolder()
  // The first slice is quieter than the second, which sets the level; a
  // very quiet set is turned up only so far.
  saveToneSet(directory, 'pair', [45, 57], { levels: [0.2, 1] })
  saveToneSet(directory, 'whisper', [45], { levels: [0.002] })
  saveToneSet(directory, 'plain', [40])
  const context = setup(directory)
  const { machine, controls } = context
  controls.handle(press('`'))
  for (const name of ['pair', 'whisper', 'plain']) {
    if (markedSet(controls) === name) {
      controls.handle(controls.getState().picker!.index === 0 ? down : up)
    }

    moveTo(controls, name)
    // eslint-disable-next-line no-await-in-loop
    const heard = await hear(context)
    const source = loadSampleSource(
      { set: name, mode: 'pitched' },
      { directory, sampleRate: RATE }
    )
    const first = loadSliceSet(path.join(directory, name), RATE).slices[0]!
    // The voice plays a plain note of the first slice at this gain.
    const noteGain = source.gain * PLAIN_NOTE_GAIN
    const expected = previewClip(first.sound, RATE, { gain: noteGain })
    t.true(same(heard, expected), `${name} plays its first slice`)
    const ratio = peakOf([Float32Array.from(heard)]) / peakOf([expected])
    t.true(ratio > 0.999 && ratio < 1.001, `${name} ${ratio}`)
  }

  // The quiet first slice of the pair stays quiet, where it used to be
  // turned up to 0.3 on its own.
  moveTo(controls, 'pair')
  const pair = await hear(context)
  t.true(peakOf([Float32Array.from(pair)]) < 0.3 * 0.25)
  controls.dispose()
  machine.dispose()
})

test('with the filter open, a plain note sounds about as loud as its preview', async (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  const source = loadSampleSource(
    { set: 'hum', mode: 'pitched' },
    { directory, sampleRate: RATE }
  )
  const voice = new BassVoice(RATE)
  voice.source = source
  voice.sound = {
    ...DEFAULT_SOUND,
    cutoff: 1,
    resonance: 0,
    envMod: 0,
    drive: 0,
    wave: 'sample',
    sample: { set: 'hum', mode: 'pitched' },
  }
  voice.noteOn(45, false)
  const note = new Float32Array(Math.round(0.3 * RATE))
  voice.render(note, 0, note.length)
  const preview = await loadSetPreview(path.join(directory, 'hum'), {
    sampleRate: RATE,
    ...PREVIEW_LEVEL,
  })
  // The filter's soft clip takes a little off the note's peaks.
  const ratio = rms(note) / rms(preview, 0, note.length)
  t.true(ratio > 0.85 && ratio < 1.15, String(ratio))
})

test('a set moved back to plays from the cache, not from disk (#50)', async (t) => {
  const context = setup()
  const { directory, machine, controls } = context
  controls.handle(press('`'))
  const [first, second, third] = controls
    .getState()
    .picker!.sets.map((set) => set.name)
  controls.handle(down)
  const before = await hear(context)
  t.is(markedSet(controls), second!)
  controls.handle(up)
  await hear(context)
  // The slice goes bad on disk, but the set as listed is the same, so
  // moving back to it plays what was read before.
  fs.writeFileSync(path.join(directory, second!, '01.wav'), 'not a wave')
  controls.handle(down)
  const after = await hear(context)
  t.deepEqual(after, before)
  t.deepEqual(controls.getState().picker!.problems, {})
  // A set not heard yet is read from disk, so its broken slice shows.
  fs.writeFileSync(path.join(directory, third!, '01.wav'), 'not a wave')
  controls.handle(down)
  await until(() => controls.getState().picker!.problems[third!] !== undefined)
  t.truthy(controls.getState().picker!.problems[third!])
  t.is(controls.getState().picker!.problems[first!], undefined)
  controls.dispose()
  machine.dispose()
})

test('opening the picker plays nothing; moving plays the set moved to', async (t) => {
  const context = setup()
  const { machine, engine, output, controls } = context
  controls.handle(press('`'))
  await settle()
  output.advance(0.3)
  t.false(engine.previewing)
  t.true(rms(output.heard) < 1e-6)

  controls.handle(down)
  const name = markedSet(controls)
  const heard = await hear(context, 0.3)
  const expected = await loadSetPreview(path.join(machine.sampleFolder, name), {
    sampleRate: RATE,
    ...PREVIEW_LEVEL,
  })
  t.true(rms(heard) > 0.01)
  t.true(same(heard, expected))
  // It plays once and ends.
  output.advance(1)
  t.false(engine.previewing)
  t.true(rms(output.heard, output.heard.length - 400) < 1e-6)
  controls.dispose()
  machine.dispose()
})

test('the newest preview replaces the one sounding and any still loading', async (t) => {
  const context = setup()
  const { directory, machine, engine, output, controls } = context
  controls.handle(press('`'))
  controls.handle(down)
  await until(() => engine.previewing)
  output.advance(0.1)
  t.true(rms(output.heard) > 0.01)

  // Held down: the last set is asked for before the one between has
  // loaded, so only the last plays, and the first fades out at once.
  controls.handle(press('', { name: 'down', type: 'repeat' }))
  controls.handle(press('', { name: 'down', type: 'repeat' }))
  const name = markedSet(controls)
  t.is(controls.getState().picker!.index, 2)
  const heard = await hear(context)
  const expected = await loadSetPreview(path.join(directory, name), {
    sampleRate: RATE,
    ...PREVIEW_LEVEL,
  })
  const fade = 0.005 * RATE
  t.true(same(heard.slice(fade), expected.subarray(fade)))
  controls.dispose()
  machine.dispose()
})

test('closing the picker stops the preview, sounding or loading', async (t) => {
  for (const close of [
    press('', { name: 'escape' }),
    press('`'),
    press('', { name: 'return' }),
  ]) {
    const { machine, engine, output, controls } = setup()
    controls.handle(press('`'))
    controls.handle(down)
    // eslint-disable-next-line no-await-in-loop
    await until(() => engine.previewing)
    output.advance(0.1)
    controls.handle(close)
    t.is(controls.getState().picker, undefined)
    t.false(engine.previewing)
    output.advance(0.1)
    t.true(rms(output.heard, output.heard.length - 400) < 1e-6, close.name)

    // Closed while the set is still loading, it never plays.
    controls.handle(press('`'))
    controls.handle(down)
    controls.handle(close)
    // eslint-disable-next-line no-await-in-loop
    await settle()
    t.false(engine.previewing)
    controls.dispose()
    machine.dispose()
  }
})

test('Enter still loads the set, after stopping its preview', async (t) => {
  const { machine, engine, controls } = setup()
  controls.handle(press('`'))
  controls.handle(down)
  await until(() => engine.previewing)
  const name = markedSet(controls)
  controls.handle(press('', { name: 'return' }))
  t.false(engine.previewing)
  t.deepEqual(machine.bank.sound.sample, { set: name, mode: 'pitched' })
  t.is(engine.voice.source?.name, name)
  controls.dispose()
  machine.dispose()
})

test('a set that cannot be heard stays silent and is marked with why', async (t) => {
  const { directory, machine, engine, output, controls } = setup()
  controls.handle(press('`'))
  const { name: broken } = controls.getState().picker!.sets[1]!
  fs.writeFileSync(path.join(directory, broken, '01.wav'), 'not a wave')
  const { message } = machine.getState()
  controls.handle(down)
  t.is(markedSet(controls), broken)
  await until(() => controls.getState().picker!.problems[broken] !== undefined)
  output.advance(0.3)
  t.false(engine.previewing)
  t.true(rms(output.heard) < 1e-6)
  t.regex(controls.getState().picker!.problems[broken] ?? '', /\S/v)
  t.is(machine.getState().message, message)
  // The next set still plays.
  controls.handle(down)
  await until(() => engine.previewing)
  t.true(engine.previewing)
  controls.dispose()
  machine.dispose()
})
