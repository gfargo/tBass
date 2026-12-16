import fs from 'node:fs'
import path from 'node:path'
import test from 'ava'
import { detectPitch } from '@gfargo/tsoundkit/instrument'
import { saveSliceSet } from '@gfargo/tsoundkit/slices'
import { createBank, line, parseBank, serializeBank } from '../bank.js'
import { BassEngine, CHANNELS } from '../engine/engine.js'
import { BassVoice } from '../engine/voice.js'
import { patternToWav, patternToWavInSlices, renderPattern } from '../export.js'
import { emptyPattern } from '../pattern.js'
import {
  isSetName,
  KEYS_FIRST_NOTE,
  listSampleSets,
  loadSampleSource,
  setText,
  sourceForSound,
  sourceText,
} from '../samples.js'
import { DEFAULT_SOUND, type Sound } from '../sound.js'
import {
  makeMachine,
  RATE,
  rms,
  sampleFolder,
  saveToneSet,
  tone,
} from './helpers.js'

/**
A clean sound: the filter wide open with no ring, envelope or drive, so
what comes out is the source.
*/
const OPEN: Sound = {
  ...DEFAULT_SOUND,
  cutoff: 1,
  resonance: 0,
  envMod: 0,
  drive: 0,
}

const voiceWith = (
  directory: string,
  set: string,
  mode: 'pitched' | 'keys' = 'pitched'
) => {
  const voice = new BassVoice(RATE)
  voice.source = loadSampleSource(
    { set, mode },
    { directory, sampleRate: RATE }
  )
  voice.sound = { ...OPEN, wave: 'sample', sample: { set, mode } }
  return voice
}

const play = (voice: BassVoice, seconds: number) => {
  const out = new Float32Array(Math.round(seconds * RATE))
  voice.render(out, 0, out.length)
  return out
}

const pitchOf = (sound: Float32Array) =>
  detectPitch(sound, RATE, { lowest: 24, highest: 84 })?.note

test('a set name is a plain folder name', (t) => {
  t.true(isSetName('hum'))
  t.true(isSetName('my-bass_2'))
  t.false(isSetName(''))
  t.false(isSetName('..'))
  t.false(isSetName('../hum'))
  t.false(isSetName('a\\b'))
  t.false(isSetName(42))
})

test('the sample wave and its set are saved with the sound', (t) => {
  const base = createBank()
  const bank = {
    ...base,
    sound: {
      ...base.sound,
      wave: 'sample' as const,
      sample: { set: 'hum', mode: 'keys' as const },
    },
  }
  t.deepEqual(parseBank(serializeBank(bank)), bank)
  // A set kept while the wave is saw stays, for the sample wave to use.
  const kept = { ...bank, sound: { ...bank.sound, wave: 'saw' as const } }
  t.deepEqual(parseBank(serializeBank(kept)).sound.sample, {
    set: 'hum',
    mode: 'keys',
  })
})

test('an odd saved set is dropped, and the sample wave with no set is saw', (t) => {
  const read = (sound: unknown) =>
    parseBank(JSON.stringify({ version: 1, sound })).sound
  t.is(read({ wave: 'sample' }).wave, 'saw')
  t.is(read({ wave: 'sample', sample: { set: '../etc' } }).sample, undefined)
  t.is(read({ wave: 'sample', sample: { set: '../etc' } }).wave, 'saw')
  t.deepEqual(read({ wave: 'sample', sample: { set: 'hum', mode: 'odd' } }), {
    ...DEFAULT_SOUND,
    wave: 'sample',
    sample: { set: 'hum', mode: 'pitched' },
  })
  t.false('sample' in read({ wave: 'square' }))
})

test('the picker lists instrument sets first, with their notes', (t) => {
  const directory = sampleFolder()
  // Saved oldest first; the hits are the newest of all.
  const ages = { keys: 300, hum: 200, drums: 100 }
  saveToneSet(directory, 'drums', [undefined, undefined], { kind: 'hits' })
  saveToneSet(directory, 'hum', [45])
  saveToneSet(directory, 'keys', [36, 40, 43])
  for (const [name, age] of Object.entries(ages)) {
    const when = new Date(Date.now() - age * 1000)
    fs.utimesSync(path.join(directory, name, 'slices.json'), when, when)
  }

  fs.mkdirSync(path.join(directory, 'not-a-set'))
  const sets = listSampleSets(directory)
  t.deepEqual(
    sets.map((set) => set.name),
    ['hum', 'keys', 'drums']
  )
  const hum = sets.find((set) => set.name === 'hum')!
  t.deepEqual(hum, { name: 'hum', kind: 'instrument', slices: 1, roots: [45] })
  t.is(setText(hum), 'instrument, 1 slice, at A2')
  t.is(
    setText(sets.find((set) => set.name === 'keys')!),
    'instrument, 3 slices, C2–G2'
  )
  t.is(setText(sets.at(-1)!), 'hits, 2 slices')
  t.deepEqual(listSampleSets(path.join(directory, 'nowhere')), [])
})

test('a loaded set knows its reach and is turned up to full level', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  saveToneSet(directory, 'row', [36, 40, 43])
  const hum = loadSampleSource(
    { set: 'hum', mode: 'pitched' },
    { directory, sampleRate: RATE }
  )
  t.is(hum.lowest, 45 - 36)
  t.is(hum.highest, 45 + 36)
  t.is(hum.kind, 'instrument')
  t.true(hum.gain > 1.9 && hum.gain < 2.1)
  t.is(sourceText(hum), 'pitched from A2, plays E0–C5')
  const row = loadSampleSource(
    { set: 'row', mode: 'keys' },
    { directory, sampleRate: RATE }
  )
  t.is(row.lowest, KEYS_FIRST_NOTE)
  t.is(row.highest, KEYS_FIRST_NOTE + 2)
  t.is(sourceText(row), 'one slice a note, C2–D2')
  t.throws(
    () =>
      loadSampleSource(
        { set: 'gone', mode: 'pitched' },
        { directory, sampleRate: RATE }
      ),
    { message: 'not a slice set' }
  )
  t.deepEqual(
    sourceForSound(DEFAULT_SOUND, { directory, sampleRate: RATE }),
    {}
  )
  t.regex(
    sourceForSound(
      { ...DEFAULT_SOUND, sample: { set: 'gone', mode: 'pitched' } },
      { directory, sampleRate: RATE }
    ).problem ?? '',
    /"gone" \(not a slice set\)/v
  )
})

test('the sample wave plays the set at the pitch of each note', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  const voice = voiceWith(directory, 'hum')
  voice.noteOn(57, false)
  const high = play(voice, 0.25)
  t.true(rms(high) > 0.05)
  t.is(pitchOf(high), 57)
  voice.silence()
  play(voice, 0.1)
  voice.noteOn(40, false)
  t.is(pitchOf(play(voice, 0.25)), 40)
})

test('a slice with a loop keeps ringing while the note is held', (t) => {
  const directory = sampleFolder()
  // A short slice: 0.3 seconds, looped from 0.1 to 0.25.
  saveToneSet(directory, 'held', [45], {
    seconds: 0.3,
    loops: [{ start: Math.round(RATE * 0.1), end: Math.round(RATE * 0.25) }],
  })
  saveToneSet(directory, 'once', [45], { seconds: 0.3 })
  const held = voiceWith(directory, 'held')
  held.noteOn(52, false)
  const ringing = play(held, 1.5)
  // A second after the slice ran out, still sounding at its pitch.
  const late = ringing.subarray(-4000)
  t.true(rms(late) > 0.02)
  t.is(pitchOf(late), 52)
  // Let go, it fades with the envelope.
  held.noteOff()
  play(held, 0.2)
  t.true(rms(play(held, 0.1)) < 1e-4)
  // Without the loop the same note stops when the slice runs out.
  const once = voiceWith(directory, 'once')
  once.noteOn(52, false)
  t.true(rms(play(once, 1.5).subarray(-4000)) < 1e-4)
})

test('a set with no notes is pitched from the note it sounds at', (t) => {
  const directory = sampleFolder()
  const data = tone(40, 1)
  saveSliceSet(
    'low',
    {
      data,
      sampleRate: RATE,
      trim: { start: 0, end: data.length },
      markers: [],
    },
    { directory, kind: 'hits', fadeIn: 0, fadeOut: 0 }
  )
  const low = loadSampleSource(
    { set: 'low', mode: 'pitched' },
    { directory, sampleRate: RATE }
  )
  t.is(pitchOf(low.instrument.soundFor(40)!), 40)
  t.is(sourceText(low), 'pitched from E2, plays E0–C5')
})

test('the sample goes through the filter like the oscillator', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [57])
  const loud = (cutoff: number) => {
    const voice = voiceWith(directory, 'hum')
    voice.sound = { ...voice.sound, cutoff }
    voice.noteOn(69, false)
    return rms(play(voice, 0.2))
  }

  // A4 is 440 Hz: a closed filter takes most of it away.
  t.true(loud(0) < loud(1) / 4)
})

test('a note the set does not reach is silent', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'high', [72])
  const voice = voiceWith(directory, 'high')
  voice.noteOn(30, false)
  t.true(rms(play(voice, 0.2)) < 1e-6)
  voice.noteOn(48, false)
  t.true(rms(play(voice, 0.2)) > 0.05)
})

test('in keys mode each note plays its own slice, from C2', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'row', [57, 64])
  const voice = voiceWith(directory, 'row', 'keys')
  voice.noteOn(KEYS_FIRST_NOTE, false)
  t.is(pitchOf(play(voice, 0.2)), 57)
  voice.silence()
  play(voice, 0.1)
  voice.noteOn(KEYS_FIRST_NOTE + 1, false)
  t.is(pitchOf(play(voice, 0.2)), 64)
  // A slide moves to the next note's own slice.
  voice.noteOn(KEYS_FIRST_NOTE, false)
  play(voice, 0.05)
  voice.slideTo(KEYS_FIRST_NOTE + 1, false)
  t.is(pitchOf(play(voice, 0.2)), 64)
  voice.silence()
  play(voice, 0.3)
  voice.noteOn(KEYS_FIRST_NOTE + 2, false)
  t.true(rms(play(voice, 0.2)) < 1e-6)
})

test('a slide bends the sample to the next note without starting it again', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45], { seconds: 1.5 })
  const voice = voiceWith(directory, 'hum')
  voice.noteOn(45, false)
  play(voice, 0.2)
  voice.slideTo(52, false)
  const slid = play(voice, 0.3)
  t.is(pitchOf(slid.subarray(-1200)), 52)
  // Started again, the tone would be back at its loud start: a slide
  // carries on where it was, as it fades.
  const fresh = voiceWith(directory, 'hum')
  fresh.noteOn(52, false)
  t.true(rms(slid, slid.length - 800) < rms(play(fresh, 0.1)) * 0.9)
  // Sliding past the set's reach goes quiet.
  voice.slideTo(45 + 37, false)
  play(voice, 0.05)
  t.true(rms(play(voice, 0.1)) < 1e-4)
})

test('with no set loaded the sample wave plays saw', (t) => {
  const saw = new BassVoice(RATE)
  saw.sound = OPEN
  const sample = new BassVoice(RATE)
  sample.sound = { ...OPEN, wave: 'sample' }
  saw.noteOn(45, false)
  sample.noteOn(45, false)
  t.deepEqual(play(sample, 0.1), play(saw, 0.1))
})

test('picking a set plays it with the sample wave and saves it', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  const { machine, engine, changes } = makeMachine(createBank(), {
    sampleDirectory: directory,
  })
  t.is(machine.sampleFolder, directory)
  t.deepEqual(
    machine.sampleSets().map((set) => set.name),
    ['hum']
  )
  t.true(machine.pickSampleSet('hum'))
  t.is(machine.bank.sound.wave, 'sample')
  t.deepEqual(machine.bank.sound.sample, { set: 'hum', mode: 'pitched' })
  t.deepEqual(changes.at(-1)!.sound.sample, { set: 'hum', mode: 'pitched' })
  t.is(engine.voice.source?.name, 'hum')
  t.like(machine.getState().sample, { name: 'hum', mode: 'pitched' })
  t.regex(machine.getState().message ?? '', /"hum": pitched from A2/v)
  t.like(machine.getState().sample, { lowest: 9, highest: 81 })
  machine.dispose()
})

test('a note ringing as another set is picked keeps its level', (t) => {
  const directory = sampleFolder()
  // Two sets of one tone, one loud and one quiet, turned up by very
  // different gains.
  for (const [name, level] of [
    ['loud', 2],
    ['quiet', 0.06],
  ] as const) {
    const data = tone(40, 3).map((value) => value * level)
    saveSliceSet(
      name,
      {
        data,
        sampleRate: RATE,
        trim: { start: 0, end: data.length },
        markers: [],
      },
      { directory, kind: 'instrument', notes: [40], fadeIn: 0, fadeOut: 0 }
    )
  }

  const { machine, output } = makeMachine(undefined, {
    sampleDirectory: directory,
  })
  machine.pickSampleSet('loud')
  machine.setSound({ ...machine.bank.sound, decay: 1, cutoff: 1 })
  machine.noteDown(40, false)
  output.heard = []
  output.advance(0.3)
  const before = rms(output.heard, output.heard.length - 400)
  machine.pickSampleSet('quiet')
  output.heard = []
  output.advance(0.1)
  const after = rms(output.heard, 0, 400)
  t.true(after / before > 0.8 && after / before < 1.1, `${before} ${after}`)
  machine.dispose()
})

test('a set that cannot be loaded changes nothing', (t) => {
  const { machine } = makeMachine(createBank(), {
    sampleDirectory: sampleFolder(),
  })
  t.false(machine.pickSampleSet('gone'))
  t.is(machine.bank.sound.wave, 'saw')
  t.is(machine.bank.sound.sample, undefined)
  t.regex(
    machine.getState().message ?? '',
    /Couldn't load the sample set "gone"/v
  )
  machine.dispose()
})

test('A goes saw, square, sample once a set is loaded', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  const { machine } = makeMachine(createBank(), { sampleDirectory: directory })
  machine.toggleWave()
  machine.toggleWave()
  t.is(machine.bank.sound.wave, 'saw')
  machine.pickSampleSet('hum')
  machine.toggleWave()
  t.is(machine.bank.sound.wave, 'saw')
  machine.toggleWave()
  t.is(machine.bank.sound.wave, 'square')
  machine.toggleWave()
  t.is(machine.bank.sound.wave, 'sample')
  t.is(machine.getState().message, 'Wave: sample set "hum"')
  // The set is kept through saw and square.
  t.deepEqual(machine.bank.sound.sample, { set: 'hum', mode: 'pitched' })
  machine.dispose()
})

test('a saved set comes back when tBass starts again', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'row', [45, 47])
  const bank = {
    ...createBank(),
    sound: {
      ...DEFAULT_SOUND,
      wave: 'sample' as const,
      sample: { set: 'row', mode: 'keys' as const },
    },
  }
  const { machine, engine, changes } = makeMachine(bank, {
    sampleDirectory: directory,
  })
  t.is(engine.voice.source?.mode, 'keys')
  t.is(machine.bank.sound.wave, 'sample')
  t.like(machine.getState().sample, { name: 'row', mode: 'keys' })
  t.is(changes.length, 0)
  machine.dispose()
})

test('a saved set that has gone falls back to saw and says so', (t) => {
  const bank = {
    ...createBank(),
    sound: {
      ...DEFAULT_SOUND,
      wave: 'sample' as const,
      sample: { set: 'gone', mode: 'pitched' as const },
    },
  }
  const { machine, engine } = makeMachine(bank, {
    sampleDirectory: sampleFolder(),
  })
  t.is(machine.bank.sound.wave, 'saw')
  t.deepEqual(machine.bank.sound.sample, { set: 'gone', mode: 'pitched' })
  t.is(engine.voice.source, undefined)
  t.is(machine.getState().sample, undefined)
  t.regex(
    machine.getState().message ?? '',
    /"gone" \(not a slice set\), so the bass plays saw/v
  )
  machine.toggleWave()
  machine.toggleWave()
  t.is(machine.bank.sound.wave, 'saw')
  machine.dispose()
})

test('a saved set that has gone while the wave is saw is kept quietly', (t) => {
  const bank = {
    ...createBank(),
    sound: {
      ...DEFAULT_SOUND,
      sample: { set: 'gone', mode: 'pitched' as const },
    },
  }
  const { machine, changes } = makeMachine(bank, {
    sampleDirectory: sampleFolder(),
  })
  t.is(machine.getState().message, undefined)
  t.is(changes.length, 0)
  t.deepEqual(machine.bank.sound, bank.sound)
  machine.dispose()
})

test('a pattern plays through the set, and the WAV export renders it', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  const bank = {
    ...createBank(),
    patterns: [line('a2 . e2 .'), ...createBank().patterns.slice(1)],
    current: 0,
    tempo: 120,
    sound: {
      ...OPEN,
      wave: 'sample' as const,
      sample: { set: 'hum', mode: 'pitched' as const },
    },
  }
  const source = loadSampleSource(bank.sound.sample, {
    directory,
    sampleRate: RATE,
  })
  const sampled = renderPattern(bank, { sampleRate: RATE, source })
  const saw = renderPattern(bank, { sampleRate: RATE })
  t.is(sampled.length, saw.length)
  t.notDeepEqual(sampled, saw)
  const mono = sampled.filter((_, index) => index % CHANNELS === 0)
  // 120 BPM: a step is 1000 frames at 8 kHz. Step 3 plays E2.
  t.is(pitchOf(mono.subarray(2100, 2500)), 40)
  t.is(pitchOf(mono.subarray(100, 500)), 45)
  t.throws(() => renderPattern(bank, { sampleRate: 44_100, source }), {
    instanceOf: RangeError,
  })
  t.true(patternToWav(bank, { sampleRate: RATE, source }).length > 44)
  // The engine plays the same line live.
  const engine = new BassEngine(RATE, () => bank.patterns[0]!, bank.sound)
  engine.voice.source = source
  engine.start(0)
  const live = engine.render(2600).filter((_, index) => index % CHANNELS === 0)
  t.is(pitchOf(live.subarray(2100, 2500)), 40)
})

test('the export key renders the set playing, a slice at a time', async (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  const base = createBank()
  const bank = {
    ...base,
    patterns: [line('a2 . e2 .'), ...base.patterns.slice(1)],
  }
  const { machine } = makeMachine(bank, { sampleDirectory: directory })
  t.deepEqual(machine.exportSource(machine.bank.sound, RATE), {})
  machine.pickSampleSet('hum')
  const { sound } = machine.bank
  // The set playing is used as it is at its own rate, and loaded afresh at
  // another.
  const live = machine.exportSource(sound, RATE)
  t.is(live.source, machine.exportSource(sound, RATE).source)
  t.is(live.source?.name, 'hum')
  const other = machine.exportSource(sound, RATE * 2).source
  t.not(other, live.source)
  t.is(other?.instrument.sampleRate, RATE * 2)
  const options = { sampleRate: RATE, source: live.source }
  let pauses = 0
  t.deepEqual(
    await patternToWavInSlices(machine.bank, {
      ...options,
      async pause() {
        pauses++
      },
    }),
    patternToWav(machine.bank, options)
  )
  t.true(pauses > 0)
  t.notDeepEqual(
    patternToWav(machine.bank, options),
    patternToWav(machine.bank, { sampleRate: RATE })
  )
  // A set that has gone since is said, and the WAV plays saw.
  fs.rmSync(path.join(directory, 'hum'), { recursive: true })
  t.regex(
    machine.exportSource(sound, RATE * 2).problem ?? '',
    /Couldn't load the sample set "hum"/v
  )
  machine.dispose()
})

test('an empty bank still plays when a set is picked', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'hum', [45])
  const base = createBank()
  const { machine, advance, output } = makeMachine(
    { ...base, patterns: base.patterns.map(() => emptyPattern()) },
    { sampleDirectory: directory }
  )
  machine.pickSampleSet('hum')
  machine.noteDown(45, false)
  advance(0.1)
  t.true(rms(output.heard) > 0.01)
  machine.dispose()
})
