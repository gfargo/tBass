import { NOTE_NAMES } from '@gfargo/tsoundkit/instrument'

/**
One step of a bass line. A step that is off is a rest; its note is kept, so
turning it back on brings the note back.
*/
export type Step = {
  readonly on: boolean
  /**
  MIDI note number.
  */
  readonly note: number
  /**
  Louder, with the filter opening further.
  */
  readonly accent: boolean
  /**
  Hold this note into the next step and glide to its pitch. Into the same
  pitch, it's a tie.
  */
  readonly slide: boolean
}

export type Pattern = {
  readonly steps: readonly Step[]
  /**
  How many steps play before the pattern starts again.
  */
  readonly length: number
}

/**
Steps a pattern holds and can play, and how many it starts with.
*/
export const MAX_STEPS = 64
export const DEFAULT_LENGTH = 16
export const STEPS_PER_BEAT = 4
export const BEATS_PER_BAR = 4
export const STEPS_PER_BAR = STEPS_PER_BEAT * BEATS_PER_BAR

/**
The lowest and highest notes a step can hold: E0 to C5.
*/
export const LOWEST_NOTE = 16
export const HIGHEST_NOTE = 72
/**
Where a new step's note starts: C2.
*/
export const DEFAULT_NOTE = 36

export const clampNote = (note: number): number =>
  Math.min(HIGHEST_NOTE, Math.max(LOWEST_NOTE, Math.round(note)))

/**
`note` moved by octaves to one a step can hold, for a MIDI keyboard that
reaches past them: every key plays, and keeps its note's name.
*/
export const foldNote = (note: number): number =>
  note > HIGHEST_NOTE
    ? note - 12 * Math.ceil((note - HIGHEST_NOTE) / 12)
    : note < LOWEST_NOTE
      ? note + 12 * Math.ceil((LOWEST_NOTE - note) / 12)
      : note

export const clampLength = (length: number): number =>
  Math.min(MAX_STEPS, Math.max(1, Math.round(length)))

export const REST: Step = {
  on: false,
  note: DEFAULT_NOTE,
  accent: false,
  slide: false,
}

export const emptyPattern = (length = DEFAULT_LENGTH): Pattern => ({
  steps: Array.from({ length: MAX_STEPS }, () => REST),
  length: clampLength(length),
})

/**
A note's name with its octave, as C2 or F#1.
*/
export const noteName = (note: number): string =>
  `${NOTE_NAMES[((note % 12) + 12) % 12]}${Math.floor(note / 12) - 1}`

/**
A note's frequency in hertz.
*/
export const noteFrequency = (note: number): number =>
  440 * 2 ** ((note - 69) / 12)

/**
A copy of `pattern` with step `index` changed.
*/
export const setStep = (
  pattern: Pattern,
  index: number,
  change: Partial<Step>
): Pattern => {
  if (index < 0 || index >= MAX_STEPS) {
    return pattern
  }

  const steps = [...pattern.steps]
  const step = { ...steps[index]!, ...change }
  steps[index] = { ...step, note: clampNote(step.note) }
  return { ...pattern, steps }
}

/**
The pattern with `note` held from the step before `index` into it.
*/
export const tieInto = (
  pattern: Pattern,
  index: number,
  note: number
): Pattern =>
  setStep(
    setStep(pattern, (index - 1 + pattern.length) % pattern.length, {
      slide: true,
    }),
    index,
    { on: true, note, accent: false, slide: false }
  )

/**
The pattern with every playing step moved up or down by `semitones`, as
far as the notes allow: a line keeps its shape, so it stops at an edge
rather than squashing.
*/
export const transpose = (pattern: Pattern, semitones: number): Pattern => {
  const used = pattern.steps.slice(0, pattern.length).filter((step) => step.on)
  if (semitones === 0 || used.length === 0) {
    return pattern
  }

  const notes = used.map((step) => step.note)
  const room =
    semitones > 0
      ? Math.min(semitones, HIGHEST_NOTE - Math.max(...notes))
      : Math.max(semitones, LOWEST_NOTE - Math.min(...notes))
  if (room === 0) {
    return pattern
  }

  // Steps past the length, and rests, move too, but never off the keys.
  return {
    ...pattern,
    steps: pattern.steps.map((step) => ({
      ...step,
      note: clampNote(step.note + room),
    })),
  }
}

/**
The pattern turned by `by` steps within its length: 1 moves every step one
later, and the last comes round to the start.
*/
export const rotate = (pattern: Pattern, by: number): Pattern => {
  const { length } = pattern
  const shift = ((by % length) + length) % length
  if (shift === 0) {
    return pattern
  }

  const playing = pattern.steps.slice(0, length)
  const steps = [...pattern.steps]
  for (const [index, step] of playing.entries()) {
    steps[(index + shift) % length] = step
  }

  return { ...pattern, steps }
}

/**
The pattern at twice its length, with the line played again in the second half
for changing there, or undefined when that is more than a pattern holds.
*/
export const double = (pattern: Pattern): Pattern | undefined => {
  const { length } = pattern
  if (length * 2 > MAX_STEPS) {
    return undefined
  }

  const line = pattern.steps.slice(0, length)
  return {
    steps: [...line, ...line, ...pattern.steps.slice(length * 2)],
    length: length * 2,
  }
}

export const isEmpty = (pattern: Pattern): boolean =>
  pattern.steps.slice(0, pattern.length).every((step) => !step.on)

/**
The notes the playing steps use, lowest and highest, or undefined when
none play.
*/
export const noteRange = (
  pattern: Pattern
): { low: number; high: number } | undefined => {
  const notes = pattern.steps
    .slice(0, pattern.length)
    .filter((step) => step.on)
    .map((step) => step.note)
  return notes.length === 0
    ? undefined
    : { low: Math.min(...notes), high: Math.max(...notes) }
}

/**
What plays on each step: where a note starts, how many steps it lasts and
whether it glides into the next note. A step with slide holds into the next
playing step; one into the same pitch ties the two into one longer note.
Used by the MIDI export and the screen.
*/
export type PlayedNote = {
  readonly start: number
  readonly note: number
  readonly accent: boolean
  /**
  Steps from the start until the gate closes. A note that slides is held
  the whole way into the step it slides to; others close at half a step.
  */
  readonly steps: number
}

/**
The fraction of a step a note without slide is held for.
*/
export const GATE = 0.5

export const playedNotes = (pattern: Pattern): PlayedNote[] => {
  const { length } = pattern
  const notes: PlayedNote[] = []
  let index = 0
  while (index < length) {
    const step = pattern.steps[index]!
    if (!step.on) {
      index++
      continue
    }

    let end = index
    let held = step
    // Slides into the same pitch tie the notes together.
    while (
      held.slide &&
      end + 1 < length &&
      pattern.steps[end + 1]!.on &&
      pattern.steps[end + 1]!.note === step.note
    ) {
      end++
      held = pattern.steps[end]!
    }

    const slidesOn =
      held.slide && end + 1 < length && pattern.steps[end + 1]!.on
    notes.push({
      start: index,
      note: step.note,
      accent: step.accent,
      steps: end - index + (slidesOn || held.slide ? 1 : GATE),
    })
    index = end + 1
  }

  return notes
}
