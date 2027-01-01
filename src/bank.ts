import path from 'node:path'
import { loadSavedFile, type LoadedFile } from '@gfargo/tsoundkit/autosave'
import { isSetName } from '@gfargo/tsoundkit/sample-sets'
import { configDirectory } from '@gfargo/tsoundkit/settings'
import { clampTempo, DEFAULT_TEMPO, SWINGS } from './engine/engine.js'
import {
  clampLength,
  DEFAULT_LENGTH,
  emptyPattern,
  stepNotes,
  stepOf,
  MAX_STEPS,
  REST,
  type Pattern,
  type Step,
} from './pattern.js'
import {
  clampKnob,
  DEFAULT_SOUND,
  KNOBS,
  SAMPLE_MODES,
  WAVES,
  type SampleChoice,
  type SampleMode,
  type Sound,
  type Wave,
} from './sound.js'

/**
Patterns a bank holds, picked with 1 to 4.
*/
export const PATTERN_SLOTS = 4

/**
The most patterns a song chains, as in tDrums.
*/
export const SONG_LENGTH = 32

/**
Everything tBass keeps between runs: the four patterns, the one playing,
the tempo, the swing, the sound, with the sample set it plays by name, and
the song that chains the patterns.
*/
export type Bank = {
  readonly patterns: readonly Pattern[]
  readonly current: number
  readonly tempo: number
  readonly swing: number
  readonly sound: Sound
  /**
  The song: pattern slots (from 0) to play in order, then from the top.
  */
  readonly song: readonly number[]
  /**
  Whether keys held together play and record as a chord.
  */
  readonly chords: boolean
}

/**
The newest file this reads. A bank with no chords is still written as version
1, which a tBass from before them opens too; one with chords isn't, so that
it can't drop them and save over the file.
*/
const BANK_VERSION = 2

/**
Where patterns are kept unless `--bank` says otherwise.
*/
export const defaultBankPath = (): string =>
  path.join(configDirectory('tbass'), 'patterns.json')

/**
Write a line from note names: a note such as `c2`, `d#2` or `a#1`, `.` for
a rest, and after a note `!` for an accent and `~` for a slide. A chord has a
`+` between its notes, such as `c2+e2+g2!`.
*/
export const line = (text: string): Pattern => {
  const pattern = emptyPattern()
  const steps = [...pattern.steps]
  const words = text.trim().split(/\s+/v)
  for (const [index, word] of words.entries()) {
    if (word === '.') {
      continue
    }

    const match =
      /^(?<notes>[a-g]#?-?\d(?:\+[a-g]#?-?\d)*)(?<marks>[!~]*)$/v.exec(
        word.toLowerCase()
      )
    if (!match?.groups) {
      throw new Error(`Can't read the step "${word}"`)
    }

    const names = [
      'c',
      'c#',
      'd',
      'd#',
      'e',
      'f',
      'f#',
      'g',
      'g#',
      'a',
      'a#',
      'b',
    ]
    const { notes, marks } = match.groups
    steps[index] = stepOf(
      notes!.split('+').map((each) => {
        const name = each.replace(/-?\d$/v, '')
        const octave = Number(each.slice(name.length))
        return names.indexOf(name) + (octave + 1) * 12
      }),
      { accent: marks!.includes('!'), slide: marks!.includes('~') }
    )
  }

  return { steps, length: words.length }
}

/**
The lines a new bank starts with, so there's something to hear and change
on the first run.
*/
export const STARTER_PATTERNS: readonly Pattern[] = [
  line('c2! c2 c3~ c2 . d#2! c2 g2~ g1 c2! . a#1~ c2 d#2!~ f2 c3!'),
  line('a1! . a2 a1 . a1 g2~ a1 a1! . a2 a1 c2~ d2 e2! a1'),
  line('d#2!~ d#2~ d#2 . f2~ g2 . d#2! a#1 . c2~ c2 d#2!~ g2~ d#2 c2'),
  emptyPattern(),
]

export const createBank = (): Bank => ({
  patterns: STARTER_PATTERNS,
  current: 0,
  tempo: DEFAULT_TEMPO,
  swing: 0.5,
  sound: DEFAULT_SOUND,
  song: [],
  chords: false,
})

/**
A song as the screen numbers its patterns: `1 1 2 3`.
*/
export const songText = (song: readonly number[]): string =>
  song.map((slot) => slot + 1).join(' ')

/**
The bank as JSON, with each step written short: [note, accent, slide] for
a note, with a list of the notes above it for a chord, and `null` for a rest,
so the file stays small and easy to read.
*/
export const serializeBank = (bank: Bank): string => {
  const patterns = bank.patterns.map((pattern) => {
    const steps = pattern.steps.map((step) =>
      step.on
        ? [
            step.note,
            step.accent ? 1 : 0,
            step.slide ? 1 : 0,
            ...(step.above === undefined ? [] : [step.above]),
          ]
        : null
    )
    // Rests after the last note needn't be written.
    while (steps.length > 0 && steps.at(-1) === null) {
      steps.pop()
    }

    return { length: pattern.length, steps }
  })
  const hasChords = bank.patterns.some(({ steps }) =>
    steps.some((step) => step.on && stepNotes(step).length > 1)
  )
  return `${JSON.stringify(
    {
      version: hasChords ? BANK_VERSION : 1,
      tempo: bank.tempo,
      swing: bank.swing,
      current: bank.current,
      sound: bank.sound,
      song: bank.song,
      ...(bank.chords && { chords: true }),
      patterns,
    },
    undefined,
    1
  )}\n`
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const readStep = (value: unknown): Step => {
  if (!Array.isArray(value) || typeof value[0] !== 'number') {
    return REST
  }

  const [note, accent, slide, above] = value as unknown[]
  return stepOf(
    [
      Number.isFinite(note) ? (note as number) : REST.note,
      ...(Array.isArray(above) ? (above as unknown[]) : []).filter(
        (each): each is number => Number.isFinite(each)
      ),
    ],
    { accent: Boolean(accent), slide: Boolean(slide) }
  )
}

const readPattern = (value: unknown): Pattern => {
  if (!isRecord(value)) {
    return emptyPattern()
  }

  const steps = Array.isArray(value['steps']) ? value['steps'] : []
  const length =
    typeof value['length'] === 'number' && Number.isFinite(value['length'])
      ? clampLength(value['length'])
      : DEFAULT_LENGTH
  return {
    steps: Array.from({ length: MAX_STEPS }, (_, index) =>
      readStep(steps[index])
    ),
    length,
  }
}

/**
The sample set a sound names: a plain folder name and how it plays
(`pitched` unless it says `keys`).
*/
const readSample = (value: unknown): SampleChoice | undefined => {
  if (!isRecord(value) || !isSetName(value['set'])) {
    return undefined
  }

  const mode = SAMPLE_MODES.includes(value['mode'] as SampleMode)
    ? (value['mode'] as SampleMode)
    : 'pitched'
  return { set: value['set'], mode }
}

const readSound = (value: unknown): Sound => {
  if (!isRecord(value)) {
    return DEFAULT_SOUND
  }

  const knobs: Record<string, number> = {}
  for (const knob of KNOBS) {
    const number = value[knob]
    if (typeof number === 'number' && Number.isFinite(number)) {
      knobs[knob] = clampKnob(number)
    }
  }

  const sample = readSample(value['sample'])
  let wave = WAVES.includes(value['wave'] as Wave)
    ? (value['wave'] as Wave)
    : DEFAULT_SOUND.wave
  // The sample wave with no set to play is the saw.
  if (wave === 'sample' && sample === undefined) {
    wave = 'saw'
  }

  return {
    ...DEFAULT_SOUND,
    ...knobs,
    wave,
    ...(sample !== undefined && { sample }),
  }
}

/**
A bank from the JSON `serializeBank` writes. Anything missing or out of
range falls back to its default rather than failing.
*/
export const parseBank = (text: string): Bank => {
  const data: unknown = JSON.parse(text)
  if (!isRecord(data)) {
    throw new Error('it holds no patterns')
  }

  if (typeof data['version'] === 'number' && data['version'] > BANK_VERSION) {
    throw new Error('it was saved by a newer tBass')
  }

  const saved = Array.isArray(data['patterns']) ? data['patterns'] : []
  const patterns = Array.from({ length: PATTERN_SLOTS }, (_, index) =>
    readPattern(saved[index])
  )
  const tempo =
    typeof data['tempo'] === 'number' && Number.isFinite(data['tempo'])
      ? clampTempo(data['tempo'])
      : DEFAULT_TEMPO
  const swing = SWINGS.includes(data['swing'] as (typeof SWINGS)[number])
    ? (data['swing'] as number)
    : 0.5
  const current =
    typeof data['current'] === 'number' &&
    Number.isSafeInteger(data['current']) &&
    data['current'] >= 0 &&
    data['current'] < PATTERN_SLOTS
      ? data['current']
      : 0
  const song = (Array.isArray(data['song']) ? data['song'] : [])
    .filter(
      (slot): slot is number =>
        Number.isSafeInteger(slot) && slot >= 0 && slot < PATTERN_SLOTS
    )
    .slice(0, SONG_LENGTH)
  return {
    patterns,
    current,
    tempo,
    swing,
    sound: readSound(data['sound']),
    song,
    chords: data['chords'] === true,
  }
}

export type LoadedBank = LoadedFile<Bank> & { bank: Bank }

/**
Read the bank at `file`, or start a new one. A file that can't be read is
never saved over (`keep`); a broken one is copied aside first.
*/
export const loadBank = (file: string): LoadedBank => {
  const loaded = loadSavedFile(file, {
    parse: parseBank,
    fresh: createBank,
    serialize: serializeBank,
    what: 'patterns',
    app: 'tBass',
  })
  return { ...loaded, bank: loaded.value }
}
