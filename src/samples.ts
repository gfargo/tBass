import fs from 'node:fs/promises'
import path from 'node:path'
import {
  detectPitch,
  instrumentFromSet,
  type SampledInstrument,
} from '@gfargo/tsoundkit/instrument'
import {
  listSliceSets,
  loadSliceSet,
  readSliceManifest,
  slicesDirectory,
  type SliceKind,
} from '@gfargo/tsoundkit/slices'
import { decodeWav, resample } from '@gfargo/tsoundkit/wav'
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
A saved set as the picker lists it.
*/
export type SampleSetInfo = {
  /**
  The set's folder name, which is what a bank saves.
  */
  readonly name: string
  readonly kind: SliceKind
  readonly slices: number
  /**
  The notes its slices sound at, lowest first, where they're known.
  */
  readonly roots: readonly number[]
}

/**
The longest a set is heard for as the picker moves to it, in seconds, and
the fade at its end when it's cut short there.
*/
export const PREVIEW_SECONDS = 2
const PREVIEW_FADE_SECONDS = 0.08

/**
Where a preview peaks: about where a note of a set peaks through the voice.
*/
const PREVIEW_LEVEL = 0.3

/**
Slice files bigger than this aren't read for a preview.
*/
const PREVIEW_MAX_BYTES = 64 * 1024 * 1024

/**
A set's name as a bank may hold it: a plain folder name, never a path.
*/
export const isSetName = (name: unknown): name is string =>
  typeof name === 'string' &&
  name !== '' &&
  name !== '.' &&
  name !== '..' &&
  name.length <= 255 &&
  !name.includes('/') &&
  !name.includes('\\') &&
  !name.includes('\0')

/**
The saved sets in `directory`: sets made to play as notes first, then
hits, each newest first.
*/
export const listSampleSets = (
  directory: string = slicesDirectory()
): SampleSetInfo[] => {
  const sets = listSliceSets(directory).map((entry) => {
    let roots: number[] = []
    try {
      const notes = readSliceManifest(entry.folder)
        .slices.map((slice) => slice.note)
        .filter((note) => note !== undefined)
      roots = [...new Set(notes)].toSorted((a, b) => a - b)
    } catch {
      // Listed a moment ago; it may have gone since. Show it without notes.
    }

    return { name: entry.name, kind: entry.kind, slices: entry.slices, roots }
  })
  return sets.toSorted(
    (a, b) => Number(b.kind === 'instrument') - Number(a.kind === 'instrument')
  )
}

/**
A set as one line of the picker: its kind, its slices and its notes.
*/
export const setText = (set: SampleSetInfo): string => {
  const slices = `${set.slices} ${set.slices === 1 ? 'slice' : 'slices'}`
  const roots =
    set.roots.length === 0
      ? ''
      : set.roots.length === 1
        ? `, at ${noteName(set.roots[0]!)}`
        : `, ${noteName(set.roots[0]!)}–${noteName(set.roots.at(-1)!)}`
  return `${set.kind}, ${slices}${roots}`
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

  let peak = 0
  for (const { sound } of set.slices) {
    for (const value of sound) {
      peak = Math.max(peak, Math.abs(value))
    }
  }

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
    gain: peak > 0 ? Math.min(MAX_GAIN, 1 / peak) : 1,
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

/**
How the set `name` in `directory` sounds, for the picker to play as it
moves to it: its first slice as it was cut, so an instrument set plays one
note at its own root, unpitched. No longer than `PREVIEW_SECONDS`, faded
out when cut short, and at the level the voice plays a set. The slice is
read without holding up the screen. Rejects with a short reason when the
set can't be read.
*/
export const loadSetPreview = async (
  name: string,
  {
    directory = slicesDirectory(),
    sampleRate,
  }: { readonly directory?: string; readonly sampleRate: number }
): Promise<Float32Array> => {
  if (!isSetName(name)) {
    throw new Error('not a slice set')
  }

  const folder = path.join(directory, name)
  const first = readSliceManifest(folder).slices[0]
  if (first === undefined) {
    throw new Error('it has no slices')
  }

  const file = path.join(folder, first.file)
  const stats = await fs.stat(file)
  if (!stats.isFile() || stats.size > PREVIEW_MAX_BYTES) {
    throw new Error('not a slice it can play')
  }

  const wav = decodeWav(await fs.readFile(file))
  const longest = Math.round(PREVIEW_SECONDS * wav.sampleRate)
  const kept = wav.data.subarray(0, longest)
  const sound =
    wav.sampleRate === sampleRate
      ? Float32Array.from(kept)
      : resample(kept, wav.sampleRate, sampleRate)

  let peak = 0
  for (const value of sound) {
    peak = Math.max(peak, Math.abs(value))
  }

  const gain = peak > 0 ? Math.min(MAX_GAIN, 1 / peak) * PREVIEW_LEVEL : 0
  const fade =
    wav.data.length > longest
      ? Math.min(sound.length, Math.round(PREVIEW_FADE_SECONDS * sampleRate))
      : 0
  for (let index = 0; index < sound.length; index++) {
    const left = sound.length - index
    sound[index]! *= left < fade ? (gain * left) / fade : gain
  }

  return sound
}
