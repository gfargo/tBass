import path from 'node:path'
import { Limiter } from '@gfargo/tsoundkit/dsp'
import { encodeMidi, type MidiNote } from '@gfargo/tsoundkit/midi'
import { encodeWav, Pcm16Encoder } from '@gfargo/tsoundkit/wav'
import type { Bank } from './bank.js'
import { BassEngine, CHANNELS } from './engine/engine.js'
import { playedNotes, STEPS_PER_BEAT, type Pattern } from './pattern.js'
import type { SampleSource } from './samples.js'

export const EXPORT_RATE = 44_100
export const MAX_LOOPS = 64
const TICKS_PER_BEAT = 96
const STEP_TICKS = TICKS_PER_BEAT / STEPS_PER_BEAT
/**
Seconds of ring left after the last step, so the last note isn't cut.
*/
const TAIL_SECONDS = 0.6
/**
Ticks a sliding note runs into the next, so a synth playing the file
glides between them.
*/
const SLIDE_OVERLAP = 2

export type ExportFormat = 'wav' | 'mid'

export const exportFormat = (file: string): ExportFormat | undefined => {
  const extension = path.extname(file).toLowerCase()
  if (extension === '.wav') {
    return 'wav'
  }

  if (extension === '.mid' || extension === '.midi') {
    return 'mid'
  }

  return undefined
}

/**
Where step `count` (from the start) begins, in ticks, with swing on every
second step.
*/
const stepTick = (count: number, swing: number): number =>
  Math.round(
    count * STEP_TICKS + (count % 2 === 1 ? (swing - 0.5) * 2 * STEP_TICKS : 0)
  )

/**
One pass of a pattern's notes for a MIDI file, starting `offset` steps in.
*/
const passNotes = (
  pattern: Pattern,
  swing: number,
  offset: number
): MidiNote[] =>
  playedNotes(pattern).map((played) => {
    const count = offset + played.start
    const start = stepTick(count, swing)
    const end = stepTick(count + Math.ceil(played.steps), swing)
    const whole = Number.isSafeInteger(played.steps)
    return {
      tick: start,
      note: played.note,
      velocity: played.accent ? 120 : 84,
      duration: whole
        ? end - start + SLIDE_OVERLAP
        : Math.round(played.steps * STEP_TICKS),
    }
  })

/**
The notes of patterns played one after another, for a MIDI file. Swing
falls on every second step from the start, as it does live.
*/
export const chainNotes = (
  patterns: readonly Pattern[],
  swing: number
): MidiNote[] => {
  const notes: MidiNote[] = []
  let offset = 0
  for (const pattern of patterns) {
    notes.push(...passNotes(pattern, swing, offset))
    offset += pattern.length
  }

  return notes
}

/**
The pattern's notes `loops` times through, for a MIDI file.
*/
export const midiNotes = (
  pattern: Pattern,
  swing: number,
  loops = 1
): MidiNote[] =>
  chainNotes(
    Array.from({ length: loops }, () => pattern),
    swing
  )

/**
The patterns an export plays, in order: `chain` (pattern slots, such as the
song) or else the current pattern, `loops` times through.
*/
export const exportOrder = (
  bank: Bank,
  { chain, loops = 1 }: { chain?: readonly number[]; loops?: number } = {}
): Pattern[] => {
  const once = (chain ?? [bank.current]).map((slot) => bank.patterns[slot]!)
  return Array.from({ length: loops }, () => once).flat()
}

export type MidiExportOptions = {
  readonly loops?: number
  readonly name?: string
  /**
  Pattern slots to play in order, such as the song, in place of the
  current pattern.
  */
  readonly chain?: readonly number[]
}

/**
The current pattern, or the chain, as a Standard MIDI File, `loops` times
through.
*/
export const patternToMidi = (
  bank: Bank,
  { loops = 1, name = 'tBass', chain }: MidiExportOptions = {}
): Uint8Array => {
  const order = exportOrder(bank, { chain, loops })
  const steps = order.reduce((sum, pattern) => sum + pattern.length, 0)
  return encodeMidi(
    [
      {
        name: 'Bass',
        channel: 0,
        // General MIDI's synth bass.
        program: 38,
        notes: chainNotes(order, bank.swing),
      },
    ],
    {
      tempo: bank.tempo,
      ticksPerBeat: TICKS_PER_BEAT,
      name,
      end: steps * STEP_TICKS,
    }
  )
}

export type RenderOptions = {
  readonly loops?: number
  /**
  Pattern slots to play in order, such as the song, in place of the
  current pattern.
  */
  readonly chain?: readonly number[]
  readonly sampleRate?: number
  /**
  The sample set the sample wave plays, loaded at `sampleRate`. Without
  one, that wave renders as saw.
  */
  readonly source?: SampleSource
}

/**
Frames rendered, then encoded, between pauses: about a fifth of a second
of audio, a few milliseconds of work, so the app keeps drawing and playing
while it exports.
*/
const SLICE_FRAMES = 8192
/**
Frames rendered at a time, as live. A slice is a whole number of blocks, so
pausing changes nothing in the file.
*/
const BLOCK_FRAMES = 1024

/**
Render the pattern, or the chain, a slice at a time, yielding between
slices; returns the whole of it.
*/
function* renderSlices(
  bank: Bank,
  { loops = 1, chain, sampleRate = EXPORT_RATE, source }: RenderOptions = {}
): Generator<void, Float32Array> {
  if (source !== undefined && source.instrument.sampleRate !== sampleRate) {
    throw new RangeError(
      `the sample set is loaded at ${source.instrument.sampleRate} Hz, not ${sampleRate} Hz`
    )
  }

  const order = exportOrder(bank, { chain, loops })
  let pass = 0
  const engine = new BassEngine(sampleRate, () => order[pass]!, bank.sound)
  engine.voice.source = source
  engine.setTempo(bank.tempo)
  engine.swing = bank.swing
  // Each pass plays the next pattern; stop at the end, so the last note
  // rings out rather than starting over.
  engine.onPatternEnd = () => {
    if (pass + 1 >= order.length) {
      engine.stop()
    } else {
      pass++
    }
  }

  engine.start(0)
  const limiter = new Limiter({ sampleRate, channels: CHANNELS })
  const steps = order.reduce((sum, pattern) => sum + pattern.length, 0)
  const frames =
    Math.ceil(engine.stepFrames * steps) + Math.round(TAIL_SECONDS * sampleRate)
  const total = frames + limiter.latency
  const audio = new Float32Array(total * CHANNELS)
  for (let at = 0; at < total; at += BLOCK_FRAMES) {
    if (at > 0 && at % SLICE_FRAMES === 0) {
      yield
    }

    const count = Math.min(BLOCK_FRAMES, total - at)
    const chunk = limiter.process(engine.render(count))
    audio.set(chunk, at * CHANNELS)
  }

  // The limiter holds audio back to see peaks coming; drop that much from
  // the start so the first note is on time.
  return audio.subarray(limiter.latency * CHANNELS)
}

/**
Render the pattern a slice at a time, then encode it as a WAV file a slice
at a time, yielding between slices.
*/
function* wavSlices(
  bank: Bank,
  options: RenderOptions = {}
): Generator<void, Uint8Array> {
  const sampleRate = options.sampleRate ?? EXPORT_RATE
  const rendering = renderSlices(bank, { ...options, sampleRate })
  let rendered = rendering.next()
  while (!rendered.done) {
    yield
    rendered = rendering.next()
  }

  const audio = rendered.value
  // An empty file's header, its sizes then set for the audio that follows.
  const header = encodeWav(new Float32Array(0), sampleRate, CHANNELS)
  const bytes = new Uint8Array(header.length + audio.length * 2)
  bytes.set(header)
  const view = new DataView(bytes.buffer)
  view.setUint32(4, bytes.length - 8, true)
  // The data chunk's size ends the header.
  view.setUint32(header.length - 4, audio.length * 2, true)
  // One encoder carries its dither on from slice to slice, so the file is
  // the same as `encodeWav` makes in one go.
  const encoder = new Pcm16Encoder()
  const samples = SLICE_FRAMES * CHANNELS
  for (let from = 0; from < audio.length; from += samples) {
    yield
    bytes.set(
      encoder.encode(audio.subarray(from, from + samples)),
      header.length + from * 2
    )
  }

  return bytes
}

/**
Run a slice generator to its end at once.
*/
const finish = <T>(slices: Generator<void, T>): T => {
  for (;;) {
    const { done, value } = slices.next()
    if (done) {
      return value
    }
  }
}

/**
Wait for whatever else is due, such as drawing the screen and playing.
*/
const breathe = async () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve)
  })

/**
The current pattern, or the chain, played `loops` times, as stereo audio
with a short tail, through the same voice and limiter as live.
*/
export const renderPattern = (
  bank: Bank,
  options: RenderOptions = {}
): Float32Array => finish(renderSlices(bank, options))

export const patternToWav = (
  bank: Bank,
  options: RenderOptions = {}
): Uint8Array => finish(wavSlices(bank, options))

/**
`patternToWav` a slice at a time, letting the app draw and play in between.
*/
export const patternToWavInSlices = async (
  bank: Bank,
  {
    pause = breathe,
    ...options
  }: RenderOptions & { pause?: () => Promise<void> } = {}
): Promise<Uint8Array> => {
  const slices = wavSlices(bank, options)
  for (;;) {
    const { done, value } = slices.next()
    if (done) {
      return value
    }

    // eslint-disable-next-line no-await-in-loop -- one slice at a time
    await pause()
  }
}

/**
A file name that's free: `base` for each of `extensions`, else `base-2`
and so on.
*/
export const freeExportBase = (
  base: string,
  extensions: readonly string[],
  exists: (file: string) => boolean
): string => {
  for (let count = 1; ; count++) {
    const name = count === 1 ? base : `${base}-${count}`
    if (extensions.every((extension) => !exists(`${name}.${extension}`))) {
      return name
    }
  }
}

/**
The local date and time for file names, as 20261214-093005.
*/
export const timestamp = (now = new Date()): string => {
  const two = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
}
