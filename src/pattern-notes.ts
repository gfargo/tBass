import { PPQ, type LoopNote, type NoteChange } from '@gfargo/tsoundkit/looper'
import type { EditableLoop } from '@gfargo/tsoundkit/note-edit'
import {
  BEATS_PER_BAR,
  MAX_STEPS,
  playedNotes,
  putStep,
  stepNotes,
  stepOf,
  STEPS_PER_BEAT,
  type Pattern,
} from './pattern.js'

/**
A pattern's steps as notes, for tSoundKit's piano roll and note editor, and
back. A note is held into the steps after it by slides, so its length is how
far those reach: a step with a slide holds its notes to the next one, and one
without lets go halfway.
*/

/**
Ticks in a step, as the piano roll counts them.
*/
export const STEP_TICKS = PPQ / STEPS_PER_BEAT

/**
How loud the two kinds of note are, as MIDI velocity.
*/
export const PLAIN_LOUDNESS = 84
export const ACCENT_LOUDNESS = 120

export type PatternNote = LoopNote

const keyOf = ({ tick, midi }: Pick<PatternNote, 'tick' | 'midi'>): string =>
  `${tick} ${midi}`

/**
Away from nothing to a whole number of steps: where notes start is always a
step, though the editor moves by half of one.
*/
const wholeSteps = (ticks: number): number =>
  Math.sign(ticks) * Math.ceil(Math.abs(ticks) / STEP_TICKS) * STEP_TICKS

const stepAt = (tick: number): number => Math.round(tick / STEP_TICKS)

/**
The notes of `pattern` as the piano roll has them, in the order they play.
*/
export const notesOf = (pattern: Pattern): PatternNote[] =>
  playedNotes(pattern).map(({ start, note, accent, steps }) => ({
    midi: note,
    tick: start * STEP_TICKS,
    length: steps * STEP_TICKS,
    velocity: accent ? ACCENT_LOUDNESS : PLAIN_LOUDNESS,
    cycle: 0,
  }))

/**
`pattern` playing `notes` in place of its own. Its length stays, and so do an
accent and a note remembered where nothing changed.
*/
export const withNotes = (
  pattern: Pattern,
  notes: ReadonlyArray<Readonly<PatternNote>>
): Pattern => {
  let next = pattern
  for (let index = 0; index < pattern.length; index++) {
    const from = index * STEP_TICKS
    const here = notes.filter(
      ({ tick, length }) => tick <= from && tick + length > from
    )
    const before = pattern.steps[index]!
    if (here.length === 0) {
      next = putStep(next, index, { ...before, on: false })
      continue
    }

    const starts = here.filter(({ tick }) => tick === from)
    const step = stepOf(
      here.map(({ midi }) => midi),
      {
        slide: here.some(
          ({ tick, length }) => tick + length >= from + STEP_TICKS
        ),
      }
    )
    const same =
      before.on && stepNotes(before).join(' ') === stepNotes(step).join(' ')
    next = putStep(next, index, {
      ...step,
      accent:
        starts.length > 0
          ? starts.some(({ velocity }) => velocity > PLAIN_LOUDNESS)
          : same && before.accent,
    })
  }

  return next
}

/**
What the notes of a pattern need of the machine that plays it.
*/
export type PatternHolder = {
  readonly pattern: Pattern
  readonly playing: boolean
  readonly recording: boolean
  /**
  Put `pattern` in place of the one here, as one change to take back.
  */
  replaceNotes(pattern: Pattern): void
  /**
  Take back the last change to the pattern here, or bring one back. Whether
  there was one.
  */
  undoHere(way: 'back' | 'again'): boolean
}

type Kept = { readonly note: PatternNote; readonly as: PatternNote }

/**
The pattern being heard as a loop the note editor can change. It hands out the
same object for a note for as long as the note is there, whatever moves it, and
the same ones again when a change is taken back.
*/
export class PatternNotes implements EditableLoop {
  readonly hasLoop = true
  readonly beatsPerBar = BEATS_PER_BAR
  /**
  Half steps, as a note let go halfway through a step is half of one long.
  */
  readonly quantize = '1/32'
  private readonly kept = new WeakMap<Pattern, readonly Kept[]>()
  private current: PatternNote[] = []
  private from: Pattern | undefined

  constructor(private readonly holder: PatternHolder) {}

  get recordingNow(): boolean {
    return this.holder.recording
  }

  get running(): boolean {
    return this.holder.playing
  }

  get loopTicks(): number {
    return this.holder.pattern.length * STEP_TICKS
  }

  editableNotes(): readonly PatternNote[] {
    const { pattern } = this.holder
    if (pattern !== this.from) {
      this.open(pattern)
    }

    return this.current
  }

  changeNotes(changes: readonly NoteChange[]): number {
    const wanted = new Map(changes.map(({ note, change }) => [note, change]))
    this.write(
      this.editableNotes().map((note) => {
        const change = wanted.get(note)
        if (change === undefined) {
          return { note, as: note }
        }

        const { tick = note.tick, velocity = note.velocity } = change
        return {
          note,
          as: {
            ...note,
            ...change,
            tick: this.round(note.tick + wholeSteps(tick - note.tick)),
            velocity:
              velocity === note.velocity
                ? velocity
                : velocity > note.velocity
                  ? ACCENT_LOUDNESS
                  : PLAIN_LOUDNESS,
          },
        }
      }),
      new Set(wanted.keys())
    )
    return changes.length
  }

  removeNotes(notes: ReadonlyArray<Readonly<PatternNote>>): number {
    const gone = new Set(notes)
    const before = this.editableNotes()
    const left = before.filter((note) => !gone.has(note))
    this.write(left.map((note) => ({ note, as: note })))
    return before.length - left.length
  }

  copyNotes(
    notes: ReadonlyArray<Readonly<PatternNote>>,
    later: number
  ): readonly PatternNote[] {
    const copies = notes.map((note) => {
      const copy = {
        ...note,
        tick: this.round(note.tick + wholeSteps(later)),
      }
      return { note: copy, as: copy }
    })
    this.write(
      [...this.editableNotes().map((note) => ({ note, as: note })), ...copies],
      new Set(copies.map(({ note }) => note))
    )
    const now = new Set(this.editableNotes())
    return copies.map(({ note }) => note).filter((note) => now.has(note))
  }

  undoNote(): ReturnType<EditableLoop['undoNote']> {
    const change = this.step('back')
    if (change === undefined) {
      return { result: 'nothing' }
    }

    const { came, went } = change
    const note = came[0] ?? went[0]
    if (note === undefined) {
      return { result: 'unsnapped', moved: 0 }
    }

    return came.length === 0
      ? { result: 'undone', note, notes: went.length }
      : {
          result: change.moved ? 'unedited' : 'unremoved',
          note,
          notes: came.length,
        }
  }

  bringBack(): ReturnType<EditableLoop['bringBack']> {
    const change = this.step('again')
    const note = change?.came[0] ?? change?.went[0]
    return change === undefined || note === undefined
      ? { result: 'nothing' }
      : { result: 'edited', note, notes: change.came.length }
  }

  /**
  Take a change back or bring it back, and say which notes came, in the places
  they have now, and which went.
  */
  private step(
    way: 'back' | 'again'
  ): { came: PatternNote[]; went: PatternNote[]; moved: boolean } | undefined {
    // As they are now, before the change moves them.
    // eslint-disable-next-line unicorn/no-declarations-before-early-exit
    const before = new Map(
      this.editableNotes().map((note) => [note, { ...note }])
    )
    if (!this.holder.undoHere(way)) {
      return undefined
    }

    const now = this.editableNotes()
    const came = now.filter((note) => {
      const was = before.get(note)
      return (
        was === undefined ||
        keyOf(was) !== keyOf(note) ||
        was.length !== note.length ||
        was.velocity !== note.velocity
      )
    })
    const here = new Set(now)
    return {
      came,
      went: [...before].flatMap(([note, was]) => (here.has(note) ? [] : [was])),
      moved: came.some((note) => before.has(note)),
    }
  }

  private round(tick: number): number {
    const { loopTicks } = this
    return ((tick % loopTicks) + loopTicks) % loopTicks
  }

  /**
  Put the notes into the pattern, each `as` it should be. Where two land on
  one place, the `first` of them is the one kept.
  */
  private write(
    notes: ReadonlyArray<{ note: PatternNote; as: PatternNote }>,
    first: ReadonlySet<Readonly<PatternNote>> = new Set()
  ): void {
    const { pattern } = this.holder
    const end = pattern.length * STEP_TICKS
    const placed = notes
      .map(({ note, as }) => ({
        note,
        as: { ...as, length: Math.min(as.length, end - as.tick) },
      }))
      .toSorted((a, b) => Number(first.has(b.note)) - Number(first.has(a.note)))
    const next = withNotes(
      pattern,
      placed.map(({ as }) => as)
    )
    const owners = new Map<string, PatternNote>()
    for (const { note, as } of placed) {
      if (!owners.has(keyOf(as))) {
        owners.set(keyOf(as), note)
      }
    }

    this.keep(next, owners)
    this.holder.replaceNotes(next)
  }

  private keep(
    pattern: Pattern,
    owners: ReadonlyMap<string, PatternNote>
  ): void {
    this.kept.set(
      pattern,
      notesOf(pattern).map((as) => ({
        // A copy, as the note itself changes when another pattern is shown.
        note: owners.get(keyOf(as)) ?? { ...as },
        as,
      }))
    )
  }

  /**
  Show `pattern`'s notes. One seen before has the notes it had then, and any
  other those still where they were.
  */
  private open(pattern: Pattern): void {
    if (!this.kept.has(pattern)) {
      this.keep(
        pattern,
        new Map(this.current.map((note) => [keyOf(note), note]))
      )
    }

    this.from = pattern
    this.current = this.kept
      .get(pattern)!
      .map(({ note, as }) => Object.assign(note, as))
  }
}

/**
The step a note starts on, for the cursor.
*/
export const stepOfNote = ({ tick }: Pick<PatternNote, 'tick'>): number =>
  Math.min(MAX_STEPS - 1, stepAt(tick))
