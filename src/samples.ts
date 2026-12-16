import path from 'node:path'
import {
  detectPitch,
  instrumentFromSet,
  type SampledInstrument,
} from '@gfargo/tsoundkit/instrument'
import {
  isSetName,
  peakOf,
  setGain,
  type SetLevel,
} from '@gfargo/tsoundkit/sample-sets'
import {
  loadSliceSet,
  slicesDirectory,
  type SliceKind,
} from '@gfargo/tsoundkit/slices'
import { PLAIN_NOTE_GAIN } from './engine/voice.js'
import { HIGHEST_NOTE, LOWEST_NOTE, noteName } from './pattern.js'
import type { SampleChoice, SampleMode, Sound } from './sound.js'

/**
In `keys` mode the first slice is on C2, the note key Z plays at the
starting octave, and each slice after it on the next note up.
*/
export const KEYS_FIRST_NOTE = 36

/**
The longest a pitched note is kept, in seconds. A bass note seldom rings
longer, and shorter sounds are quicker to make.
*/
const MAX_SECONDS = 4

/**
How far a quiet set is turned up to meet the oscillator's level.
*/
const MAX_GAIN = 16

/**
How loud the picker plays a set's preview: as loud as a plain note of the
set once it's loaded. A loaded set's loudest slice is turned up to full
(at most `MAX_GAIN` times), and the voice plays a note without an accent
at `PLAIN_NOTE_GAIN`; the engine adds a preview to the mix as it is. The
filter and drive aren't counted, as they change with the knobs.
*/
export const PREVIEW_LEVEL: SetLevel = {
  level: PLAIN_NOTE_GAIN,
  maxGain: MAX_GAIN * PLAIN_NOTE_GAIN,
}

/**
A sample set loaded and ready to play at one rate.
*/
export type SampleSource = {
  readonly name: string
  readonly kind: SliceKind
  readonly mode: SampleMode
  readonly instrument: SampledInstrument
  /**
  What the set is turned up by, so its loudest slice plays as loud as the
  oscillator.
  */
  readonly gain: number
  /**
  The lowest and highest notes it plays.
  */
  readonly lowest: number
  readonly highest: number
  /**
  Slices that couldn't be read. The rest still play.
  */
  readonly problems: readonly string[]
}

/**
Load the set `choice` names from `directory`, at `sampleRate`. Throws with
a short reason when it can't.
*/
export const loadSampleSource = (
  choice: SampleChoice,
  {
    directory = slicesDirectory(),
    sampleRate,
  }: { readonly directory?: string; readonly sampleRate: number }
): SampleSource => {
  if (!isSetName(choice.set)) {
    throw new Error('not a slice set')
  }

  const set = loadSliceSet(path.join(directory, choice.set), sampleRate)
  if (set.slices.length === 0) {
    throw new Error(set.problems[0] ?? 'it has no slices')
  }

  const peak = peakOf(set.slices.map(({ sound }) => sound))

  // A set whose slices carry no note, such as hits, is pitched from the
  // note its first slice sounds at, where it has one, rather than from C4.
  const root =
    choice.mode === 'pitched' &&
    set.slices.every((slice) => slice.note === undefined)
      ? detectPitch(set.slices[0]!.sound, sampleRate, { lowest: LOWEST_NOTE })
          ?.note
      : undefined
  const instrument = instrumentFromSet(set, {
    sampleRate,
    mode: choice.mode,
    root,
    firstNote: KEYS_FIRST_NOTE,
    maxSeconds: MAX_SECONDS,
    // Every note a step can hold, so none is made twice.
    cacheSize: HIGHEST_NOTE - LOWEST_NOTE + 1,
  })
  return {
    name: choice.set,
    kind: set.kind,
    mode: choice.mode,
    instrument,
    gain: peak > 0 ? setGain(peak, { level: 1, maxGain: MAX_GAIN }) : 1,
    lowest: instrument.lowest,
    highest: instrument.highest,
    problems: set.problems,
  }
}

/**
Whether `source` plays `note`.
*/
export const sourcePlays = (source: SampleSource, note: number): boolean =>
  note >= source.lowest && note <= source.highest

/**
How a loaded set plays, in words: where it's pitched from and which of
tBass's notes it reaches.
*/
export const sourceText = (source: SampleSource): string => {
  const low = Math.max(LOWEST_NOTE, source.lowest)
  const high = Math.min(HIGHEST_NOTE, source.highest)
  const reach =
    low > high ? 'none of the bass notes' : `${noteName(low)}–${noteName(high)}`
  if (source.mode === 'keys') {
    return `one slice a note, ${reach}`
  }

  const { roots } = source.instrument
  const from =
    roots.length === 1
      ? noteName(roots[0]!)
      : `${noteName(roots[0]!)}–${noteName(roots.at(-1)!)}`
  return `pitched from ${from}, plays ${reach}`
}

/**
The set a sound plays, loaded at `sampleRate`, or why it can't be. Nothing
when the sound names no set.
*/
export const sourceForSound = (
  sound: Sound,
  options: { readonly directory?: string; readonly sampleRate: number }
): { source?: SampleSource; problem?: string } => {
  if (sound.sample === undefined) {
    return {}
  }

  try {
    return { source: loadSampleSource(sound.sample, options) }
  } catch (error) {
    return {
      problem: `Couldn't load the sample set "${sound.sample.set}" (${(error as Error).message})`,
    }
  }
}
