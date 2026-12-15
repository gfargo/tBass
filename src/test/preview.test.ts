import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import { detectPitch } from '@gfargo/tsoundkit/instrument'
import type { KeyPress } from '@gfargo/tsoundkit/keys'
import { createBank } from '../bank.js'
import { emptyPattern } from '../pattern.js'
import { loadSetPreview, PREVIEW_SECONDS } from '../samples.js'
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

/**
The set the picker is on.
*/
const pickedSet = (controls: Controls): string => {
  const picker = controls.getState().picker!
  return picker.sets[picker.index]!.name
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
A machine and its keys on a folder of three sets, each a tone at its own
note.
*/
const setup = () => {
  const directory = sampleFolder()
  saveToneSet(directory, 'last', [40])
  saveToneSet(directory, 'high', [60])
  saveToneSet(directory, 'low', [45])
  const base = createBank()
  const bank = { ...base, patterns: base.patterns.map(() => emptyPattern()) }
  const { machine, engine, output } = makeMachine(bank, {
    sampleDirectory: directory,
  })
  const controls = new Controls({ machine })
  return { directory, machine, engine, output, controls }
}

test('a preview is the first slice as cut, at the level the voice plays', async (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'row', [45, 57])
  saveToneSet(directory, 'hits', [undefined, 50], { kind: 'hits' })
  const firstNotes: Array<[string, number]> = [
    ['row', 45],
    ['hits', 60],
  ]
  for (const [name, note] of firstNotes) {
    // eslint-disable-next-line no-await-in-loop
    const sound = await loadSetPreview(name, { directory, sampleRate: RATE })
    t.is(sound.length, Math.round(0.6 * RATE), name)
    t.is(detectPitch(sound, RATE)?.note, note, name)
    const peak = Math.max(...sound.map((value) => Math.abs(value)))
    t.true(peak > 0.29 && peak < 0.31, name)
  }
})

test('a long slice is cut short with a fade', async (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'drone', [45], { seconds: 4 })
  const sound = await loadSetPreview('drone', {
    directory,
    sampleRate: RATE,
  })
  t.is(sound.length, PREVIEW_SECONDS * RATE)
  t.true(Math.abs(sound.at(-1)!) < 0.001)
  t.true(rms(sound, sound.length - 200, sound.length) < rms(sound, 0, 200) / 4)
})

test('a set that cannot be read is refused', async (t) => {
  const directory = sampleFolder()
  await t.throwsAsync(loadSetPreview('gone', { directory, sampleRate: RATE }))
  await t.throwsAsync(loadSetPreview('../up', { directory, sampleRate: RATE }))
})

test('opening the picker plays nothing; moving plays the set moved to', async (t) => {
  const { machine, engine, output, controls } = setup()
  controls.handle(press('k'))
  await settle()
  output.advance(0.3)
  t.false(engine.previewing)
  t.true(rms(output.heard) < 1e-6)

  controls.handle(down)
  const name = pickedSet(controls)
  await until(() => engine.previewing)
  const start = output.heard.length
  output.advance(0.3)
  const expected = await loadSetPreview(name, {
    directory: machine.sampleFolder,
    sampleRate: RATE,
  })
  const heard = output.heard.slice(start)
  t.true(rms(heard) > 0.05)
  t.true(heard.every((value, at) => Math.abs(value - expected[at]!) < 1e-6))
  // It plays once and ends.
  output.advance(1)
  t.false(engine.previewing)
  t.true(rms(output.heard, output.heard.length - 400) < 1e-6)
  controls.dispose()
  machine.dispose()
})

test('the newest preview replaces the one sounding and any still loading', async (t) => {
  const { directory, machine, engine, output, controls } = setup()
  controls.handle(press('k'))
  controls.handle(down)
  await until(() => engine.previewing)
  output.advance(0.1)
  t.true(rms(output.heard) > 0.05)

  // Held down: the third set is asked for before the second has loaded, so
  // only the third plays, and the first fades out at once.
  controls.handle(press('', { name: 'down', type: 'repeat' }))
  controls.handle(press('', { name: 'down', type: 'repeat' }))
  const name = pickedSet(controls)
  t.is(controls.getState().picker!.index, 0)
  await until(() => engine.previewing)
  const start = output.heard.length
  output.advance(0.5)
  const expected = await loadSetPreview(name, {
    directory,
    sampleRate: RATE,
  })
  const heard = output.heard.slice(start)
  const fade = 0.005 * RATE
  t.true(
    heard
      .slice(fade)
      .every((value, at) => Math.abs(value - expected[at + fade]!) < 1e-6)
  )
  controls.dispose()
  machine.dispose()
})

test('closing the picker stops the preview, sounding or loading', async (t) => {
  for (const close of [
    press('', { name: 'escape' }),
    press('k'),
    press('', { name: 'return' }),
  ]) {
    const { machine, engine, output, controls } = setup()
    controls.handle(press('k'))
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
    controls.handle(press('k'))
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
  controls.handle(press('k'))
  controls.handle(down)
  await until(() => engine.previewing)
  const name = pickedSet(controls)
  controls.handle(press('', { name: 'return' }))
  t.false(engine.previewing)
  t.deepEqual(machine.bank.sound.sample, { set: name, mode: 'pitched' })
  t.is(engine.voice.source?.name, name)
  controls.dispose()
  machine.dispose()
})

test('a broken set stays silent, and says nothing', async (t) => {
  const { directory, machine, engine, output, controls } = setup()
  controls.handle(press('k'))
  const { name: broken } = controls.getState().picker!.sets[1]!
  fs.writeFileSync(path.join(directory, broken, '01.wav'), 'not a wave')
  const { message } = machine.getState()
  controls.handle(down)
  t.is(pickedSet(controls), broken)
  await settle()
  output.advance(0.3)
  t.false(engine.previewing)
  t.true(rms(output.heard) < 1e-6)
  t.is(machine.getState().message, message)
  // The next set still plays.
  controls.handle(down)
  await until(() => engine.previewing)
  t.true(engine.previewing)
  controls.dispose()
  machine.dispose()
})
