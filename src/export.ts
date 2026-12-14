import path from 'node:path'
import { Limiter } from '@gfargo/tsoundkit/dsp'
import { encodeMidi, type MidiNote } from '@gfargo/tsoundkit/midi'
import { encodeWav } from '@gfargo/tsoundkit/wav'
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
The pattern's notes `loops` times through, for a MIDI file.
*/
export const midiNotes = (
  pattern: Pattern,
  swing: number,
  loops = 1
): MidiNote[] => {
  const notes: MidiNote[] = []
  const once = playedNotes(pattern)
  for (let loop = 0; loop < loops; loop++) {
    for (const played of once) {
      const count = loop * pattern.length + played.start
      const start = stepTick(count, swing)
      const end = stepTick(count + Math.ceil(played.steps), swing)
      const whole = Number.isSafeInteger(played.steps)
      const duration = whole
        ? end - start + SLIDE_OVERLAP
        : Math.round(played.steps * STEP_TICKS)
      notes.push({
        tick: start,
        note: played.note,
        velocity: played.accent ? 120 : 84,
        duration,
      })
    }
  }

  return notes
}

/**
The current pattern as a Standard MIDI File, `loops` times through.
*/
export const patternToMidi = (
  bank: Bank,
  { loops = 1, name = 'tBass' } = {}
): Uint8Array => {
  const pattern = bank.patterns[bank.current]!
  return encodeMidi(
    [
      {
        name: 'Bass',
        channel: 0,
        // General MIDI's synth bass.
        program: 38,
        notes: midiNotes(pattern, bank.swing, loops),
      },
    ],
    {
      tempo: bank.tempo,
      ticksPerBeat: TICKS_PER_BEAT,
      name,
      end: pattern.length * loops * STEP_TICKS,
    }
  )
}

export type RenderOptions = {
  readonly loops?: number
  readonly sampleRate?: number
  /**
  The sample set the sample wave plays, loaded at `sampleRate`. Without
  one, that wave renders as saw.
  */
  readonly source?: SampleSource
}

/**
The current pattern played `loops` times, as stereo audio with a short
tail, through the same voice and limiter as live.
*/
export const renderPattern = (
  bank: Bank,
  { loops = 1, sampleRate = EXPORT_RATE, source }: RenderOptions = {}
): Float32Array => {
  if (source !== undefined && source.instrument.sampleRate !== sampleRate) {
    throw new RangeError(
      `the sample set is loaded at ${source.instrument.sampleRate} Hz, not ${sampleRate} Hz`
    )
  }

  const pattern = bank.patterns[bank.current]!
  const engine = new BassEngine(sampleRate, () => pattern, bank.sound)
  engine.voice.source = source
  engine.setTempo(bank.tempo)
  engine.swing = bank.swing
  // Stop at the end, so the last note rings out rather than starting over.
  let passes = 0
  engine.onPatternEnd = () => {
    passes++
    if (passes >= loops) {
      engine.stop()
    }
  }

  engine.start(0)
  const limiter = new Limiter({ sampleRate, channels: CHANNELS })
  const frames =
    Math.ceil(engine.stepFrames * pattern.length * loops) +
    Math.round(TAIL_SECONDS * sampleRate)
  const total = frames + limiter.latency
  const audio = new Float32Array(total * CHANNELS)
  const block = 1024
  for (let at = 0; at < total; at += block) {
    const count = Math.min(block, total - at)
    const chunk = limiter.process(engine.render(count))
    audio.set(chunk, at * CHANNELS)
  }

  // The limiter holds audio back to see peaks coming; drop that much from
  // the start so the first note is on time.
  return audio.subarray(limiter.latency * CHANNELS)
}

export const patternToWav = (
  bank: Bank,
  options: RenderOptions = {}
): Uint8Array => {
  const sampleRate = options.sampleRate ?? EXPORT_RATE
  return encodeWav(
    renderPattern(bank, { ...options, sampleRate }),
    sampleRate,
    CHANNELS
  )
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
