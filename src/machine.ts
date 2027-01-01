import type { SoundState } from '@gfargo/tsoundkit/header'
import { NoteEditor, type NoteEditKey } from '@gfargo/tsoundkit/note-edit'
import type { JamButton } from '@gfargo/tsoundkit/jam'
import { MessageBoard } from '@gfargo/tsoundkit/messages'
import { slicesDirectory } from '@gfargo/tsoundkit/slices'
import { beatsUntil, type BarWait, type SyncPort } from '@gfargo/tsoundkit/sync'
import { TapTempo } from '@gfargo/tsoundkit/tempo'
import {
  clearedMessage,
  unclearedMessage,
  UndoHistory,
} from '@gfargo/tsoundkit/undo'
import { createAudioWorker } from '@gfargo/tsoundkit/worker'
import { CHORDS_KEY_LABEL as CHORDS_KEY, keyLabel } from './ui/keys.js'
import { PATTERN_SLOTS, SONG_LENGTH, songText, type Bank } from './bank.js'
import {
  type BassEngine,
  clampTempo,
  MAX_TEMPO,
  MIN_TEMPO,
  SWINGS,
} from './engine/engine.js'
import type { AudioOutput } from './output.js'
import { PatternNotes, PLAIN_LOUDNESS, stepOfNote } from './pattern-notes.js'
import {
  addNote,
  clampLength,
  clampNote,
  emptyPattern,
  HIGHEST_NOTE,
  isEmpty,
  nextEmpty,
  LOWEST_NOTE,
  MAX_STEPS,
  noteName,
  putStep,
  roomFor,
  stepNotes,
  stepOf,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  double,
  rotate,
  setStep,
  chordText,
  tieInto,
  transpose,
  type Pattern,
  type Step,
} from './pattern.js'
import {
  loadSampleSource,
  loadSampleSourceAsync,
  sourceForSound,
  sourcePlays,
  sourceText,
  type SampleSource,
  type SetLane,
} from './samples.js'
import {
  clampKnob,
  KNOB_INFO,
  knobText,
  STARTER_SOUNDS,
  starterFor,
  type Knob,
  type SampleMode,
  type Sound,
  type Wave,
} from './sound.js'
import { BassSync } from './sync.js'

/**
The octaves the note keys can play in: the key Z is C of this octave.
*/
export const MIN_OCTAVE = 0
export const MAX_OCTAVE = 4
export const DEFAULT_OCTAVE = 2

/**
What the screen draws.
*/
export type MachineState = {
  readonly bank: Bank
  readonly playing: boolean
  readonly recording: boolean
  /**
  Beats left in the count-in being heard, or undefined when not counting
  in.
  */
  readonly countingIn: number | undefined
  /**
  While play waits for the other apps' next bar (`--sync`) with nothing
  heard yet: when it starts, the time heard now and the tempo, for
  tSoundKit's countdown. Undefined otherwise.
  */
  readonly barWait: BarWait | undefined
  /**
  Step entry: while stopped, note keys write at the cursor.
  */
  readonly stepEntry: boolean
  /**
  The step being heard, while playing.
  */
  readonly step: number | undefined
  readonly cursor: number
  readonly octave: number
  /**
  Keys held together play and record as a chord.
  */
  readonly chords: boolean
  readonly click: boolean
  readonly muted: boolean
  /**
  The other app in the jam that the MIDI controller plays now, if one does.
  */
  readonly playingOn: string | undefined
  /**
  The pattern that plays next, when one is waiting for this one to end.
  */
  readonly queued: number | undefined
  /**
  The song plays in place of one pattern looping.
  */
  readonly songMode: boolean
  /**
  Where in the song the pattern playing is, in song mode; undefined before
  the song has started.
  */
  readonly songPosition: number | undefined
  readonly message: string | undefined
  /**
  Where the sound goes, for the header: the player, or that the sound is
  off or no player was found.
  */
  readonly sound: SoundState
  /**
  The filter's cutoff as heard now, envelope included, 0 to 1 on the
  cutoff knob's scale.
  */
  readonly filter: number
  readonly sync: string | undefined
  /**
  The sample set loaded for the sample wave, if any.
  */
  readonly sample:
    | {
        readonly name: string
        readonly mode: SampleMode
        /**
        How it plays, in words.
        */
        readonly text: string
        /**
        The lowest and highest notes it plays.
        */
        readonly lowest: number
        readonly highest: number
      }
    | undefined
}

/**
A change Backspace can take back and Ctrl+Y can bring back: one step, or a
whole pattern as it was before a change to all of it (a clear, a copy over
it, a transpose, a turn or a new length). Taking it back or bringing it back
swaps what it holds with what is there now, so the same change goes either
way.
*/
type Recorded =
  | {
      readonly pattern: number
      readonly index: number
      step: Step
    }
  | {
      readonly pattern: number
      whole: Pattern
      cursor: number
      /**
      What was done, to follow "Took back" and "Brought back".
      */
      readonly what: string
      /**
      What a clear emptied, such as "pattern 2", so taking it back says it
      came back.
      */
      readonly cleared?: string
    }
  | {
      /**
      The song as it was before it was cleared.
      */
      song: readonly number[]
      readonly cleared: string
    }

export type MachineOptions = {
  readonly bank: Bank
  readonly engine: BassEngine
  readonly output: AudioOutput
  /**
  Called after every change to the bank, to save it.
  */
  readonly onBankChange?: (bank: Bank) => void
  readonly undo?: number
  /**
  Bars of clicks before recording starts from a stop, 0 to 2. Defaults to
  1.
  */
  readonly countIn?: number
  readonly sync?: SyncPort
  /**
  How often to look at where the line is while it plays, in ms.
  */
  readonly pollMs?: number
  readonly now?: () => number
  /**
  Where saved sample sets are found. tSoundKit's shared slices folder
  unless given.
  */
  readonly sampleDirectory?: string
  /**
  Where the sets the picker marks are read, so the keys and the line never
  wait for one: tSoundKit's audio worker. Without one they are read in this
  thread, a timer tick at a time, as where no threads can start.
  */
  readonly worker?: Pick<ReturnType<typeof createAudioWorker>, 'lane'>
  /**
  The clock notices fade by, in ms. `Date.now` unless given.
  */
  readonly messageClock?: () => number
}

/**
How many of the sets heard in the picker are kept, for moving back to one.
*/
const HEARD_SETS = 2

const roundTempo = (tempo: number): number => Math.round(tempo * 10) / 10

/**
What to say when there's no song to play.
*/
const EMPTY_SONG = 'The song is empty: 6 adds this pattern to it'

/**
The bars a count-in can last.
*/
export const MAX_COUNT_IN = 2
export const DEFAULT_COUNT_IN = 1

export const clampCountIn = (bars: number): number =>
  Number.isFinite(bars)
    ? Math.min(MAX_COUNT_IN, Math.max(0, Math.round(bars)))
    : DEFAULT_COUNT_IN

/**
Seconds the screen waits between redraws for the filter alone: every other
15 ms poll, about 30 a second, smooth to the eye at half the drawing.
*/
export const FILTER_REDRAW_GAP = 0.025

/**
A note played while nothing recorded, and the step it would have gone on.
*/
type HeardNote = {
  slot: number
  index: number
  note: number
  accent: boolean
  frame: number
  /**
  How many steps its key was held. Undefined while it is down.
  */
  steps?: number
}

/**
A key held while recording: where its note began, and how many steps of it are
written.
*/
type HeldNote = {
  readonly note: number
  readonly slot: number
  readonly index: number
  readonly frame: number
  written: number
}

/**
Seconds in which three keys go down together when a chord is meant.
*/
const CHORD_SECONDS = 0.08

/**
The most notes kept for a capture: more than anyone plays in one pattern.
*/
const MAX_HEARD = 256

/**
The whole of tBass apart from the screen: the bank of patterns, the engine
that plays them, the cursor, recording, the knobs and the link to the other
apps. The screen reads `getState` and calls the methods; the methods never
draw.
*/
export class BassMachine {
  readonly engine: BassEngine
  readonly output: AudioOutput
  private bankValue: Bank
  private recordingValue = false
  /**
  Notes played over the line while nothing recorded, oldest first.
  */
  private heardNotes: HeardNote[] = []
  /**
  The keys held down while recording, written into the line step by step for as
  long as they are held: one, unless chords are on.
  */
  private holding: HeldNote[] = []
  /**
  The last note recorded, which those struck with it are taken back with, and
  the pattern as it was left.
  */
  private struck: { index: number; frame: number; left: Pattern } | undefined
  /**
  In step entry, the step the keys still down went in at: one more joins them.
  */
  private entry: { index: number; readonly notes: Set<number> } | undefined
  /**
  When the last keys went down, to tell a chord played with chords off.
  */
  private downs: number[] = []
  /**
  The pattern's notes on a piano roll, and what edits them there.
  */
  readonly notes: PatternNotes
  readonly editor: NoteEditor
  private stepEntryValue = false
  private cursorValue = 0
  private octaveValue = DEFAULT_OCTAVE
  private queuedValue: number | undefined
  private songModeValue = false
  /**
  The place in the song of the pattern playing, in song mode: -1 until the
  song starts, after the pattern playing when song mode came on.
  */
  private songIndex = -1
  /**
  What the message line says: notices that fade, and problems that stay
  until Esc or until they clear.
  */
  readonly messages: MessageBoard
  private state: MachineState
  private readonly listeners = new Set<() => void>()
  private readonly history: UndoHistory<Recorded>
  private readonly taps = new TapTempo({ min: MIN_TEMPO, max: MAX_TEMPO })
  private readonly onBankChange?: (bank: Bank) => void
  private readonly poll: ReturnType<typeof setInterval> | undefined
  private readonly now: () => number
  /**
  When `tick` last redrew, on the `now` clock.
  */
  private lastTickDraw = -Infinity
  private sync: BassSync | undefined
  private readonly countInBars: number
  /**
  The other app in the jam that the MIDI controller plays now, if one does.
  */
  private playingOn: string | undefined
  private lastStep: number | undefined
  private lastCount: number | undefined
  private lastWait: number | undefined
  private lastFilter = 0
  private readonly sampleDirectory: string | undefined
  private source: SampleSource | undefined
  /**
  The set marked in the picker, ready to play on the keys, and the last
  few sets heard there. Before the marked set is ready, or when it is the
  one playing, the keys play the sound as it is.
  */
  private hearSource: SampleSource | undefined
  private heard: SampleSource[] = []
  private readonly heardLane: SetLane
  private hearToken = 0
  private warmTimer: ReturnType<typeof setTimeout> | undefined
  /**
  A step a note was just recorded on before it was reached: the note is
  already sounding from the key, so the step stays quiet when it comes.
  */
  private skipOnce:
    { slot: number; index: number; notes: readonly number[] } | undefined

  /**
  The sound of your own that Shift+A stepped away from, to come back to
  after the last starter sound.
  */
  private ownSound: Sound | undefined

  constructor(options: MachineOptions) {
    this.bankValue = options.bank
    this.engine = options.engine
    this.output = options.output
    this.onBankChange = options.onBankChange
    this.history = new UndoHistory(options.undo)
    this.countInBars = clampCountIn(options.countIn ?? DEFAULT_COUNT_IN)
    this.now = options.now ?? (() => performance.now() / 1000)
    this.sampleDirectory = options.sampleDirectory
    this.heardLane = (
      options.worker ?? createAudioWorker({ inline: true })
    ).lane()
    this.messages = new MessageBoard({ now: options.messageClock })
    this.messages.subscribe(() => {
      this.changed()
    })
    this.engine.pattern = () => this.pattern
    this.engine.voice.sound = this.bankValue.sound
    this.engine.setTempo(this.bankValue.tempo)
    this.engine.swing = this.bankValue.swing
    this.engine.chords = this.bankValue.chords
    this.notes = new PatternNotes(this)
    this.editor = new NoteEditor(this.notes, {
      lowest: LOWEST_NOTE,
      highest: HIGHEST_NOTE,
      label: noteName,
      hear: ({ midi, velocity }) => {
        this.audition([midi], velocity > PLAIN_LOUDNESS)
      },
    })
    this.engine.onPatternEnd = () => {
      this.patternEnded()
    }

    // A skip only ever waits on the next step, so it can't swallow a later
    // loop's note.
    this.engine.skipStep = (index) => {
      const skip =
        this.skipOnce?.slot === this.bankValue.current &&
        this.skipOnce.index === index
          ? this.skipOnce.notes
          : undefined
      this.skipOnce = undefined
      // With chords on, what else the step holds still plays.
      return skip === undefined ? false : this.chords ? skip : true
    }

    if (options.sync) {
      this.sync = new BassSync(this, options.sync)
    }

    this.restoreSample()
    this.state = this.makeState()
    if (options.pollMs === 0) {
      return
    }

    this.poll = setInterval(() => {
      this.tick()
    }, options.pollMs ?? 15)
    this.poll.unref?.()
  }

  get bank(): Bank {
    return this.bankValue
  }

  get pattern(): Pattern {
    return this.bankValue.patterns[this.bankValue.current]!
  }

  get playing(): boolean {
    return this.engine.playing
  }

  get recording(): boolean {
    return this.recordingValue
  }

  /**
  Whether keys held together play and record as a chord.
  */
  get chords(): boolean {
    return this.bankValue.chords
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = (): MachineState => this.state

  /**
  Look at where the line is, and redraw if the heard step or the filter
  moved: at once for a step, and no sooner than `FILTER_REDRAW_GAP` after
  the last for the filter alone.
  */
  tick(): void {
    this.writeHeld()
    const step = this.heardStep()
    const count = this.countingIn()
    const wait = this.waitingForBar()
    // The countdown changes once a beat.
    const waitBeats =
      wait === undefined
        ? undefined
        : beatsUntil(wait.startsAt, wait.now, wait.tempo)
    const filter = this.filterPosition()
    const now = this.now()
    if (
      step === this.lastStep &&
      count === this.lastCount &&
      waitBeats === this.lastWait &&
      (!(Math.abs(filter - this.lastFilter) > 0.01) ||
        now - this.lastTickDraw < FILTER_REDRAW_GAP)
    ) {
      return
    }

    this.lastStep = step
    this.lastCount = count
    this.lastWait = waitBeats
    this.lastFilter = filter
    this.lastTickDraw = now
    this.changed()
  }

  // Transport

  togglePlay(): void {
    if (this.playing) {
      this.stop()
    } else {
      this.play()
    }
  }

  /**
  Start the line, after `countIn` bars of clicks when given.
  */
  play({ countIn = 0 }: { countIn?: number } = {}): void {
    if (this.playing) {
      return
    }

    const start = this.sync?.startFrame() ?? this.output.playFrame()
    this.skipOnce = undefined
    // The song plays from the top.
    if (this.songModeValue) {
      this.songIndex = 0
      this.selectNow(this.bankValue.song[0]!)
    }

    // Playing, notes are heard or recorded, never written at the cursor.
    this.stepEntryValue = false
    this.engine.start(start, 0, countIn * STEPS_PER_BAR)
    this.changed()
  }

  stop(): void {
    const countingIn = this.recordingValue && this.engine.downbeat !== undefined
    this.engine.stop()
    this.recordingValue = false
    if (countingIn) {
      this.say('Count-in called off')
    }

    if (this.queuedValue !== undefined) {
      this.selectNow(this.queuedValue)
    }

    this.changed()
  }

  /**
  Record: notes played while the line runs land on the step heard. From a
  stop, this starts the line too, after a count-in of `countIn` bars (one
  unless set), as in tDrums and tPiano. Pressed again during the count-in,
  it calls the take off and stops.
  */
  toggleRecord(): void {
    if (this.recordingValue && this.engine.downbeat !== undefined) {
      this.stop()
      return
    }

    this.recordingValue = !this.recordingValue
    if (!this.recordingValue) {
      this.say(undefined)
      return
    }

    if (this.playing) {
      this.say('Recording: notes land on the step you hear')
      return
    }

    this.play({ countIn: this.countInBars })
    this.say(
      this.countInBars === 0
        ? 'Recording: notes land on the step you hear'
        : `Recording after ${this.countInBars === 1 ? 'a bar' : `${this.countInBars} bars`} of clicks`
    )
  }

  /**
  Beats left in the count-in being heard: 4, 3, 2, 1 for a bar of four.
  Undefined once the pattern is heard, or with no count-in.
  */
  countingIn(): number | undefined {
    const { downbeat } = this.engine
    const steps = this.engine.countIn
    // Waiting for the other apps' bar, the count-in hasn't begun.
    if (
      downbeat === undefined ||
      steps === 0 ||
      this.waitingForBar() !== undefined
    ) {
      return undefined
    }

    const left = downbeat.frame - this.output.heardFrame()
    if (left <= 0) {
      return undefined
    }

    const beat = this.engine.stepFrames * STEPS_PER_BEAT
    return Math.min(steps / STEPS_PER_BEAT, Math.ceil(left / beat))
  }

  /**
  While play waits for the other apps' next bar (`--sync`) and nothing of
  it is heard yet, not even a count-in click: when it starts and the time
  heard now, in seconds on the engine's clock, and the tempo. Undefined
  otherwise, and always without the other apps, where play starts at once.
  */
  waitingForBar(): BarWait | undefined {
    const first = this.engine.firstSound
    if (first === undefined || this.sync === undefined) {
      return undefined
    }

    const heard = this.output.heardFrame()
    if (heard >= first) {
      return undefined
    }

    const rate = this.engine.sampleRate
    return {
      startsAt: first / rate,
      now: heard / rate,
      tempo: this.engine.tempo,
    }
  }

  /**
  Esc: stop every sound, and hide the messages showing.
  */
  silence(): void {
    this.engine.silence()
    this.messages.dismiss()
  }

  // Tempo, swing, click

  changeTempo(by: number): void {
    this.setTempo(this.bankValue.tempo + by)
  }

  setTempo(tempo: number, { remote = false } = {}): void {
    const next = clampTempo(tempo)
    if (next === this.bankValue.tempo) {
      return
    }

    this.engine.setTempo(next)
    this.update({ ...this.bankValue, tempo: next })
    if (!remote) {
      this.sync?.tempoChanged(next)
    }
  }

  tapTempo(): void {
    const tempo = this.taps.tap(this.now())
    if (tempo === undefined) {
      this.say('Tap again to set the tempo')
      return
    }

    this.setTempo(tempo)
    this.say(`Tempo ${roundTempo(this.bankValue.tempo)} from your taps`)
  }

  cycleSwing(): void {
    const index = SWINGS.indexOf(
      this.bankValue.swing as (typeof SWINGS)[number]
    )
    const swing = SWINGS[(index + 1) % SWINGS.length]!
    this.engine.swing = swing
    this.update({ ...this.bankValue, swing })
  }

  toggleClick(): void {
    this.engine.click = !this.engine.click
    this.say(this.engine.click ? 'Click on' : 'Click off')
  }

  /**
  Turn all the sound off, or back on. The line plays on behind it.
  */
  toggleMute(): void {
    this.engine.muted = !this.engine.muted
    this.say(
      this.engine.muted ? 'Muted: the line plays on, unheard' : 'Unmuted'
    )
  }

  // A MIDI controller

  /**
  A button on a MIDI controller: it does what the key for it does, but Play
  only plays and Stop only stops.
  */
  pressButton(button: JamButton): void {
    switch (button) {
      case 'play': {
        this.play()
        break
      }

      case 'stop': {
        if (this.playing) {
          this.stop()
        }

        break
      }

      case 'restart': {
        if (this.playing) {
          this.stop()
        }

        this.play()
        break
      }

      case 'record': {
        this.toggleRecord()
        break
      }

      case 'loop': {
        this.loopTake()
        break
      }

      case 'click': {
        this.toggleClick()
        break
      }

      case 'capture': {
        this.capture()
        break
      }

      case 'quantize': {
        this.say('Notes land on the steps already')
        break
      }

      case 'undo': {
        this.takeBack()
        break
      }

      case 'mute': {
        this.toggleMute()
        break
      }

      case 'previous': {
        this.nextStarterSound(-1)
        break
      }

      case 'next': {
        this.nextStarterSound()
        break
      }

      case 'previousTrack': {
        this.stepPattern(-1)
        break
      }

      case 'nextTrack': {
        this.stepPattern(1)
        break
      }
    }
  }

  /**
  Bend the notes played on the keys, in semitones.
  */
  bend(semitones: number): void {
    this.engine.bend = semitones
  }

  /**
  In a jam, `app` is the one the MIDI controller plays now.
  */
  setPlayingOn(app: string, active: boolean): void {
    this.playingOn = active ? undefined : app
    this.changed()
  }

  /**
  The Loop button: stop recording and let the line play on, or play it.
  */
  private loopTake(): void {
    if (!this.recordingValue) {
      this.play()
      return
    }

    // Counting in, the take is called off and the line plays.
    this.toggleRecord()
    this.play()
  }

  // Patterns

  /**
  Play pattern `slot` (0-3): at once when stopped, else when the one
  playing comes round to its start. Picking the waiting one again plays it
  now.
  */
  selectPattern(slot: number): void {
    if (slot < 0 || slot >= PATTERN_SLOTS) {
      return
    }

    // Picking a pattern goes back to looping one.
    if (this.songModeValue) {
      this.leaveSong()
      this.say(`Song mode off: pattern ${slot + 1} loops`)
    }

    if (!this.playing || this.queuedValue === slot) {
      this.queuedValue = undefined
      this.selectNow(slot)
      this.changed()
      return
    }

    if (slot === this.bankValue.current) {
      this.queuedValue = undefined
    } else {
      this.queuedValue = slot
    }

    this.changed()
  }

  /**
  Go to the pattern before or after this one, or the one that waits, round to
  the other end.
  */
  private stepPattern(by: 1 | -1): void {
    const from = this.queuedValue ?? this.bankValue.current
    const slot = (from + by + PATTERN_SLOTS) % PATTERN_SLOTS
    this.selectPattern(slot)
    this.say(`Pattern ${slot + 1}`)
  }

  /**
  Copy the pattern here into slot `slot`, staying on this one, as in tDrums:
  what plays and song mode go on as they were.
  */
  copyPatternTo(slot: number): void {
    if (slot < 0 || slot >= PATTERN_SLOTS) {
      return
    }

    if (slot === this.bankValue.current) {
      this.say(
        `This is pattern ${slot + 1}: Shift and another number copies it there`
      )
      return
    }

    this.rememberPattern(slot, `the copy over pattern ${slot + 1}`)
    const patterns = [...this.bankValue.patterns]
    patterns[slot] = this.pattern
    this.update({ ...this.bankValue, patterns })
    this.say(
      `Copied pattern ${this.bankValue.current + 1} to ${slot + 1}${this.takeBackHint}`
    )
  }

  /**
  Copy the pattern here into the next empty one, and go on with the copy.
  */
  copyToNext(): void {
    if (this.sayIfEmpty()) {
      return
    }

    const from = this.bankValue.current
    const slot = nextEmpty(
      this.bankValue.patterns.map((pattern) => isEmpty(pattern)),
      from
    )
    if (slot === undefined) {
      this.say(
        `All ${PATTERN_SLOTS} patterns have notes: clear one to copy into`
      )
      return
    }

    this.copyPatternTo(slot)
    this.selectPattern(slot)
    this.say(
      `Copied pattern ${from + 1} to ${slot + 1}, and you're on the copy`
    )
  }

  private selectNow(slot: number): void {
    this.queuedValue = undefined
    if (slot === this.bankValue.current) {
      return
    }

    this.cursorValue = Math.min(
      this.cursorValue,
      this.bankValue.patterns[slot]!.length - 1
    )
    this.update({ ...this.bankValue, current: slot })
  }

  private patternEnded(): void {
    if (this.songModeValue) {
      const { song } = this.bankValue
      this.songIndex = this.songIndex + 1 < song.length ? this.songIndex + 1 : 0
      this.selectNow(song[this.songIndex]!)
      this.changed()
      return
    }

    if (this.queuedValue === undefined) {
      return
    }

    this.selectNow(this.queuedValue)
    this.changed()
  }

  // Song

  get songMode(): boolean {
    return this.songModeValue
  }

  /**
  Add the pattern being edited to the end of the song.
  */
  addToSong(): void {
    const { song } = this.bankValue
    if (song.length >= SONG_LENGTH) {
      this.say(`The song is full (${SONG_LENGTH} patterns)`)
      return
    }

    this.update({ ...this.bankValue, song: [...song, this.bankValue.current] })
    this.say(`Song: ${songText(this.bankValue.song)}`)
  }

  /**
  Take the last pattern off the end of the song.
  */
  removeFromSong(): void {
    const { song } = this.bankValue
    if (song.length === 0) {
      this.say(EMPTY_SONG)
      return
    }

    this.update({ ...this.bankValue, song: song.slice(0, -1) })
    if (this.keepSongPlace()) {
      this.say(`Song: ${songText(this.bankValue.song)}`)
    }
  }

  clearSong(): void {
    if (this.bankValue.song.length === 0) {
      this.say(EMPTY_SONG)
      return
    }

    this.history.add({ song: this.bankValue.song, cleared: 'the song' })
    this.update({ ...this.bankValue, song: [] })
    if (this.keepSongPlace()) {
      this.say(this.clearedText('the song'))
    }
  }

  /**
  Play the song in place of one pattern, or go back to looping one. While
  playing, the song starts from the top when the pattern playing ends.
  */
  toggleSong(): void {
    if (this.songModeValue) {
      this.leaveSong()
      this.say(
        this.playing
          ? `Song mode off: pattern ${this.bankValue.current + 1} loops`
          : 'Song mode off'
      )
      return
    }

    const { song } = this.bankValue
    if (song.length === 0) {
      this.say(EMPTY_SONG)
      return
    }

    this.songModeValue = true
    this.queuedValue = undefined
    if (this.playing) {
      this.songIndex = -1
      this.say(`Song mode: ${songText(song)}, after this pattern`)
      return
    }

    this.songIndex = 0
    this.selectNow(song[0]!)
    this.say(`Song mode: ${songText(song)}`)
  }

  private leaveSong(): void {
    this.songModeValue = false
    this.songIndex = -1
  }

  /**
  After the song got shorter: a pattern playing that is no longer in it
  plays to its end unmarked, and the song goes on from the top. An empty
  song ends song mode. Returns false when it said so itself.
  */
  private keepSongPlace(): boolean {
    if (!this.songModeValue) {
      return true
    }

    if (this.bankValue.song.length === 0) {
      this.leaveSong()
      this.say('The song is empty, so song mode is off')
      return false
    }

    if (this.songIndex >= this.bankValue.song.length) {
      this.songIndex = -1
    }

    return true
  }

  // Editing

  moveCursor(by: number): void {
    const { length } = this.pattern
    this.cursorValue = (((this.cursorValue + by) % length) + length) % length
    this.changed()
  }

  setCursor(index: number): void {
    this.cursorValue = Math.min(Math.max(0, index), this.pattern.length - 1)
    this.changed()
  }

  toggleStep(): void {
    const step = this.pattern.steps[this.cursorValue]!
    this.editStep(this.cursorValue, { on: !step.on })
  }

  toggleAccent(): void {
    const step = this.pattern.steps[this.cursorValue]!
    this.editStep(this.cursorValue, {
      accent: !step.accent,
      on: true,
    })
  }

  toggleSlide(): void {
    const step = this.pattern.steps[this.cursorValue]!
    this.editStep(this.cursorValue, { slide: !step.slide, on: true })
  }

  /**
  Move the note or chord at the cursor up or down, and play it.
  */
  nudgePitch(semitones: number): void {
    const step = this.pattern.steps[this.cursorValue]!
    const room = roomFor(stepNotes(step), semitones)
    const notes = stepNotes(step).map((note) => note + room)
    this.editStep(this.cursorValue, {
      note: notes[0]!,
      above: notes.slice(1),
      on: true,
    })
    this.audition(notes, step.accent)
  }

  /**
  Have keys held together play as a chord, or go back to one at a time.
  */
  toggleChords(): void {
    const chords = !this.chords
    this.holding = []
    this.entry = undefined
    this.engine.chords = chords
    this.update({ ...this.bankValue, chords })
    this.say(
      chords
        ? 'Chords: keys held together play and record together'
        : 'One note at a time: a new key takes over, and letting go glides back'
    )
  }

  /**
  Put the pattern on the piano roll to edit its notes, or go back to the steps.
  */
  editNotes(): void {
    this.stepEntryValue = false
    this.say(this.editor.toggle())
    this.changed()
  }

  /**
  A key while the piano roll is up. Whether the editor took it. The cursor goes
  along, so the steps show the same place afterwards.
  */
  editKey(key: NoteEditKey): boolean {
    const result = this.editor.press(key)
    if (result === 'other') {
      return false
    }

    const { picked } = this.editor
    if (picked !== undefined) {
      this.cursorValue = Math.min(stepOfNote(picked), this.pattern.length - 1)
    }

    if (result.say !== undefined) {
      this.say(result.say)
    }

    this.changed()
    return true
  }

  /**
  For the piano roll: put `pattern` in place of this one, as one change.
  */
  replaceNotes(pattern: Pattern): void {
    this.rememberPattern(this.bankValue.current, 'the edit')
    this.replacePattern(pattern)
  }

  /**
  For the piano roll: take back or bring back a change to this pattern only.
  */
  undoHere(way: 'back' | 'again'): boolean {
    const { current } = this.bankValue
    const isHere = (change: Recorded) =>
      'pattern' in change && change.pattern === current
    const change =
      way === 'back'
        ? this.history.takeBack({ matches: isHere })
        : this.history.bringBack({ matches: isHere })
    if (change === undefined) {
      return false
    }

    this.swap(change)
    return true
  }

  changeLength(by: number): void {
    const length = clampLength(this.pattern.length + by)
    if (length === this.pattern.length) {
      return
    }

    this.rememberPattern(this.bankValue.current, 'the length change')
    this.replacePattern({ ...this.pattern, length })
    this.cursorValue = Math.min(this.cursorValue, length - 1)
    this.say(`Pattern length ${length} ${length === 1 ? 'step' : 'steps'}`)
  }

  /**
  Play the line twice as one pattern, with the cursor on the second time round
  so that it can go another way.
  */
  doublePattern(): void {
    if (this.sayIfEmpty()) {
      return
    }

    const { length } = this.pattern
    const doubled = double(this.pattern)
    if (doubled === undefined) {
      this.say(`A pattern holds ${MAX_STEPS} steps at most`)
      return
    }

    this.rememberPattern(this.bankValue.current, 'the doubling')
    this.replacePattern(doubled)
    this.cursorValue = length
    this.say(
      // All of it fits in the smallest window.
      `${length === 1 ? 'Step 2 is' : `Steps ${length + 1}–${doubled.length} are`} a copy${this.takeBackHint}`
    )
  }

  rotate(by: number): void {
    if (this.sayIfEmpty()) {
      return
    }

    this.rememberPattern(this.bankValue.current, 'turning the pattern')
    this.replacePattern(rotate(this.pattern, by))
    this.cursorValue =
      (this.cursorValue + by + this.pattern.length) % this.pattern.length
    this.changed()
  }

  transpose(semitones: number): void {
    if (this.sayIfEmpty()) {
      return
    }

    const before = this.pattern
    const after = transpose(before, semitones)
    if (after === before) {
      this.say(
        semitones > 0
          ? `The line can't go higher than ${noteName(HIGHEST_NOTE)}`
          : `The line can't go lower than ${noteName(LOWEST_NOTE)}`
      )
      return
    }

    this.rememberPattern(this.bankValue.current, 'the transpose')
    this.replacePattern(after)
  }

  clearPattern(): void {
    this.holding = []
    const slot = this.bankValue.current
    this.rememberPattern(slot, `clearing pattern ${slot + 1}`, {
      cleared: `pattern ${slot + 1}`,
    })
    this.replacePattern(emptyPattern(this.pattern.length))
    this.say(this.clearedText(`pattern ${slot + 1}`))
  }

  /**
  What to say once `what` is cleared: how to take it back, when it can be.
  */
  private clearedText(what: string): string {
    return this.history.budget > 0
      ? clearedMessage(what, { takeBack: keyLabel('takeBackNote') })
      : `Cleared ${what}`
  }

  /**
  Say so when the pattern here has no notes, for a change that has nothing
  to move. Returns whether it was empty.
  */
  private sayIfEmpty(): boolean {
    if (!isEmpty(this.pattern)) {
      return false
    }

    this.say(`Pattern ${this.bankValue.current + 1} is empty`)
    return true
  }

  /**
  Step entry on or off. While it's on and the line is stopped, each note
  key writes its note at the cursor and moves on. Starting the line ends
  it.
  */
  toggleStepEntry(): void {
    if (this.playing) {
      this.say(
        `Step entry works while stopped: ${keyLabel('playStop')} stops the line`
      )
      return
    }

    this.stepEntryValue = !this.stepEntryValue
    this.entry = undefined
    this.say(
      this.stepEntryValue
        ? "Step entry: notes go in at the cursor. ' ends it"
        : 'Step entry off: notes only play'
    )
  }

  get stepEntry(): boolean {
    return this.stepEntryValue
  }

  changeOctave(by: number): void {
    this.octaveValue = Math.min(
      MAX_OCTAVE,
      Math.max(MIN_OCTAVE, this.octaveValue + by)
    )
    this.say(`Keys play from ${noteName((this.octaveValue + 1) * 12)}`)
  }

  /**
  The note a key `semitones` above C plays in the current octave.
  */
  keyNote(semitones: number): number {
    return clampNote((this.octaveValue + 1) * 12 + semitones)
  }

  /**
  A note key went down. Recording, it lands on the step heard; stopped with
  step entry on, it goes in at the cursor and the cursor moves on;
  otherwise it is only heard, over the line if that plays, as in tPiano,
  tDrums and tBand.
  */
  noteDown(note: number, accent: boolean): void {
    this.soundKey(note, accent)
    this.hintChords()
    if (this.playing && this.recordingValue) {
      const target = this.recordStep()
      if (target !== undefined) {
        const slot = this.bankValue.current
        this.writeRecorded(target.index, note, accent)
        this.holding = [
          ...(this.chords ? this.holding : []),
          {
            note,
            slot,
            index: target.index,
            frame: target.frame,
            written: 1,
          },
        ]
        // Played a little early: the key is heard now, not again on the step.
        const { skipOnce: skip } = this
        if (target.upcoming) {
          this.skipOnce = {
            slot,
            index: target.index,
            notes:
              skip?.slot === slot && skip.index === target.index
                ? [...skip.notes, note]
                : [note],
          }
        } else if (!this.chords) {
          this.skipOnce = undefined
        }
      }

      return
    }

    if (this.playing) {
      this.hearForCapture(note, accent)
      return
    }

    if (!this.stepEntryValue) {
      return
    }

    const { entry } = this
    if (entry !== undefined && entry.notes.size > 0 && this.chords) {
      entry.notes.add(note)
      const { index } = entry
      this.history.add({
        pattern: this.bankValue.current,
        index,
        step: this.pattern.steps[index]!,
      })
      this.replacePattern(addNote(this.pattern, index, note, accent))
      this.say(
        `${chordText(this.pattern.steps[index]!)} on step ${index + 1}, ${keyLabel('takeBackNote')} takes back`
      )
      return
    }

    // A step's slide stays: it's its own key, and Shift gives the accent.
    const index = this.cursorValue
    this.writeNote(index, note, accent, this.pattern.steps[index]!.slide)
    this.cursorValue = (index + 1) % this.pattern.length
    this.entry = { index, notes: new Set([note]) }
    this.say(
      `${noteName(note)}${accent ? ' accent' : ''} on step ${index + 1}, ${keyLabel('takeBackNote')} takes back`
    )
  }

  /**
  Write the notes just played over the line into it, though nothing was
  recording: those of the last time round, as one change to take back.
  */
  capture(): void {
    if (this.recordingValue) {
      this.say("It's recording already, so what you play is kept")
      return
    }

    if (!this.playing) {
      this.say('Play the line and play over it, then capture that')
      return
    }

    const slot = this.bankValue.current
    const played = this.heardNotes.filter((each) => each.slot === slot)
    const last = played.at(-1)
    if (last === undefined) {
      this.say('Nothing to capture yet: play over the line first')
      return
    }

    const from = last.frame - this.pattern.length * this.engine.stepFrames
    const notes = played.filter(({ frame }) => frame > from)
    this.heardNotes = []
    this.rememberPattern(slot, 'the captured notes')
    let { pattern } = this
    for (const { index, note, accent } of notes) {
      pattern = this.chords
        ? addNote(pattern, index, note, accent)
        : putStep(pattern, index, stepOf([note], { accent }))
    }

    // Those held on hold the steps up to the next note, or under it in chords.
    const starts = new Set(notes.map(({ index }) => index))
    for (const { index, note, steps = 1 } of notes) {
      const { length } = pattern
      const next = this.chords
        ? undefined
        : Array.from({ length }, (_, by) => by + 1).find((by) =>
            starts.has((index + by) % length)
          )
      for (let by = 1; by < Math.min(steps, next ?? length); by++) {
        pattern = tieInto(pattern, (index + by) % length, note, {
          along: this.chords,
        })
      }
    }

    this.replacePattern(pattern)
    this.say(
      `Captured ${notes.length} ${notes.length === 1 ? 'note' : 'notes'} into the line${this.takeBackHint}`
    )
  }

  /**
  Remember a note played over the line while nothing records, and the step it
  would have gone on.
  */
  private hearForCapture(note: number, accent: boolean): void {
    const target = this.recordStep()
    if (target === undefined || target.index >= MAX_STEPS) {
      return
    }

    this.heardNotes.push({
      slot: this.bankValue.current,
      index: target.index,
      note,
      accent,
      frame: this.output.heardFrame(),
    })
    if (this.heardNotes.length > MAX_HEARD) {
      this.heardNotes.shift()
    }
  }

  /**
  A note key went down where it only sounds and writes nothing, as with the
  sample set picker open: it plays the set marked there once `hearSet` has
  it ready, and the sound as it is before.
  */
  hearNote(note: number, accent: boolean): void {
    if (this.hearSource === undefined) {
      this.soundKey(note, accent)
    } else {
      this.engine.hearDown(note, accent, this.output.playFrame())
    }
  }

  /**
  Play a key's note. One being recorded takes the line's voice, as it will
  once it's a step; any other has a voice of its own, and the line plays on. So
  does one recorded with chords on, as it joins what its step plays.
  */
  private soundKey(note: number, accent: boolean): void {
    const frame = this.output.playFrame()
    if (this.playing && this.recordingValue && !this.chords) {
      this.engine.noteDown(note, accent, frame)
    } else {
      this.engine.soloDown(note, accent, frame)
    }
  }

  noteUp(note: number): void {
    const frame = this.output.playFrame()
    this.entry?.notes.delete(note)
    if (this.holding.some((held) => held.note === note)) {
      this.writeHeld()
      this.holding = this.holding.filter((held) => held.note !== note)
    }

    const heard = this.heardNotes.findLast((each) => each.note === note)
    if (heard !== undefined && heard.steps === undefined) {
      heard.steps = Math.max(
        1,
        Math.round(
          (this.output.heardFrame() - heard.frame) / this.engine.stepFrames
        )
      )
    }

    this.engine.noteUp(note, frame)
    // A key pressed before the marked set was ready, or after it was
    // gone, ends where it began; each ignores a note it isn't holding.
    this.engine.hearUp(note, frame)
  }

  /**
  Go back to `note`, still held under the key that just came up. Recording, it
  goes into the line only if it is held on, so that keys let go of one after
  another don't each write a note. With chords on it never stopped.
  */
  noteBack(note: number): void {
    if (this.chords) {
      return
    }

    this.engine.noteBack(note, this.output.playFrame())
    const target =
      this.playing && this.recordingValue ? this.recordStep() : undefined
    this.holding =
      target === undefined
        ? []
        : [
            {
              note,
              slot: this.bankValue.current,
              index: target.index,
              frame: target.frame,
              written: 0,
            },
          ]
  }

  /**
  Write the steps the held keys have lasted into: one is once the key is still
  down past its middle. It ends a step short of going right round.
  */
  private writeHeld(): void {
    if (this.holding.length === 0) {
      return
    }

    this.holding =
      this.playing && this.recordingValue
        ? this.holding.filter(({ slot }) => slot === this.bankValue.current)
        : []
    const { stepFrames } = this.engine
    const heard = this.output.heardFrame()
    for (const held of this.holding) {
      while (
        held.written < this.pattern.length &&
        heard >= held.frame + (held.written + 0.5) * stepFrames
      ) {
        const index = (held.index + held.written) % this.pattern.length
        if (held.written === 0) {
          this.writeRecorded(index, held.note, false)
        } else {
          this.replacePattern(
            tieInto(this.pattern, index, held.note, { along: this.chords })
          )
        }

        held.written++
      }
    }
  }

  /**
  Say how to play chords, once, when three keys go down together with chords
  off: only the last of them is heard.
  */
  private hintChords(): void {
    const now = this.now()
    this.downs = [...this.downs.filter((at) => now - at < CHORD_SECONDS), now]
    if (this.chords || this.downs.length < 3) {
      return
    }

    this.messages.notice(
      `One note at a time here: ${CHORDS_KEY} plays chords`,
      {
        once: 'chords',
      }
    )
  }

  /**
  Write a recorded note. All of it, with the steps it is held into, is one
  change to take back, and so is a chord struck together.
  */
  private writeRecorded(index: number, note: number, accent: boolean): void {
    if (index >= MAX_STEPS) {
      return
    }

    const frame = this.output.heardFrame()
    const { struck } = this
    const together =
      this.chords &&
      struck?.index === index &&
      struck.left === this.pattern &&
      frame - struck.frame < this.engine.stepFrames / 2
    if (!together) {
      this.history.add({
        pattern: this.bankValue.current,
        whole: this.pattern,
        cursor: index,
        what: `step ${index + 1}`,
      })
    }

    this.replacePattern(
      this.chords
        ? addNote(this.pattern, index, note, accent)
        : putStep(this.pattern, index, stepOf([note], { accent }))
    )
    this.struck = { index, frame, left: this.pattern }
  }

  /**
  The set marked in the picker, in `mode`, or none when it has closed. The
  keys play it once it is read, on a thread of the worker, and play the
  sound as it is until then. Moving on cancels a read that hasn't
  finished, and the last two sets read are kept for moving back.
  */
  hearSet(name: string | undefined, mode: SampleMode = 'pitched'): void {
    const token = ++this.hearToken
    this.heardLane.cancel()
    this.setHearing(undefined)
    if (name === undefined) {
      this.heard = []
      return
    }

    // The set playing now plays on the keys as it is.
    if (this.source?.name === name && this.source.mode === mode) {
      return
    }

    const kept = this.heard.find(
      (source) => source.name === name && source.mode === mode
    )
    if (kept !== undefined) {
      this.heard = [kept, ...this.heard.filter((each) => each !== kept)]
      this.setHearing(kept)
      return
    }

    void loadSampleSourceAsync(
      this.heardLane,
      { set: name, mode },
      { directory: this.sampleFolder, sampleRate: this.engine.sampleRate }
    ).then((loaded) => {
      // Moved on, or closed, meanwhile: nothing was asked for any more.
      if (token !== this.hearToken || !loaded.ok) {
        return
      }

      this.heard = [loaded.value, ...this.heard].slice(0, HEARD_SETS)
      this.setHearing(loaded.value)
    })
  }

  private setHearing(source: SampleSource | undefined): void {
    this.hearSource = source
    this.engine.hear(source)
  }

  /**
  Take back the last change, newest first: a step, or a change to a whole
  pattern.
  */
  takeBack(): void {
    this.holding = []
    const last = this.history.takeBack()
    if (last === undefined) {
      this.say('Nothing to take back')
      return
    }

    const what = this.swap(last)
    this.say(
      'cleared' in last && last.cleared !== undefined
        ? unclearedMessage(last.cleared, { bringBack: keyLabel('bringBack') })
        : `Took back ${what}`
    )
  }

  /**
  Bring back the change taken back last, and the one before it on the next
  press. A new change ends that: what was taken back before it stays gone.
  */
  bringBack(): void {
    this.holding = []
    const last = this.history.bringBack()
    if (last === undefined) {
      this.say('Nothing to bring back')
      return
    }

    const what = this.swap(last)
    this.say(
      'cleared' in last && last.cleared !== undefined
        ? this.clearedText(last.cleared)
        : `Brought back ${what}`
    )
  }

  // Sound

  turnKnob(knob: Knob, by: number): void {
    this.setKnob(knob, this.bankValue.sound[knob] + by)
  }

  /**
  Put a knob at `to`, from 0 to 1, as a knob on a MIDI keyboard does.
  */
  setKnob(knob: Knob, to: number): void {
    const value = clampKnob(to)
    this.setSound({ ...this.bankValue.sound, [knob]: value })
    this.say(`${KNOB_INFO[knob].label} ${knobText(knob, value)}`)
  }

  /**
  Saw, then square, then the sample set when one is loaded, then saw again.
  */
  toggleWave(): void {
    const order: Wave[] =
      this.source === undefined
        ? ['saw', 'square']
        : ['saw', 'square', 'sample']
    const at = order.indexOf(this.bankValue.sound.wave)
    const wave = order[(at + 1) % order.length]!
    this.setSound({ ...this.bankValue.sound, wave })
    this.say(
      wave === 'sample' && this.source !== undefined
        ? `Wave: sample set "${this.source.name}"`
        : `Wave: ${wave}`
    )
  }

  /**
  The next starter sound, or with `by` -1 the one before. From a sound of your own it goes to Default, and
  after the last starter back to your own, so stepping round loses nothing.
  The sample set picked last stays, for the sample wave to come back to.
  */
  nextStarterSound(by: 1 | -1 = 1): void {
    const { sound } = this.bankValue
    const starter = starterFor(sound)
    const index = starter === undefined ? -1 : STARTER_SOUNDS.indexOf(starter)
    if (starter === undefined) {
      this.ownSound = sound
    }

    // Your own, if there is one, sits after the last starter.
    const own = this.ownSound
    const count = STARTER_SOUNDS.length + (own === undefined ? 0 : 1)
    const at = starter === undefined ? STARTER_SOUNDS.length : index
    const to = (at + by + count) % count
    if (own !== undefined && to === STARTER_SOUNDS.length) {
      this.setSound(own)
      this.say('Sound: your own again')
      return
    }

    const next = STARTER_SOUNDS[to]!
    this.setSound({
      ...next.sound,
      ...(sound.sample !== undefined && { sample: sound.sample }),
    })
    const last = STARTER_SOUNDS.at(-1)!.name
    this.say(
      starter === undefined && by === 1
        ? `Sound: ${next.name} (yours comes back after ${last})`
        : `Sound: ${next.name}`
    )
  }

  // Sample sets

  /**
  Where the sample sets are looked for.
  */
  get sampleFolder(): string {
    return this.sampleDirectory ?? slicesDirectory()
  }

  /**
  Play `sound` once, from the frame the speakers play next, in place of the
  preview still sounding; with none, stop the preview. The sample set
  picker plays a set this way before it's loaded.
  */
  preview(sound: Float32Array | undefined): void {
    if (sound === undefined) {
      this.engine.stopPreview()
      return
    }

    this.engine.preview(sound, this.output.playFrame())
  }

  /**
  Stop the preview sounding.
  */
  stopPreview(): void {
    this.engine.stopPreview()
  }

  /**
  Play the set `name` from the slices folder with the sample wave. Says why
  and changes nothing when it can't be loaded, and returns the reason;
  nothing when it loaded.
  */
  pickSampleSet(
    name: string,
    mode: SampleMode = 'pitched'
  ): string | undefined {
    let source: SampleSource
    try {
      source = this.loadSource(name, mode)
    } catch (error) {
      const reason = (error as Error).message
      this.say(`Couldn't load the sample set "${name}": ${reason}`)
      return reason
    }

    this.setSource(source)
    this.setSound({
      ...this.bankValue.sound,
      wave: 'sample',
      sample: { set: name, mode },
    })
    const skipped =
      source.problems.length > 0
        ? ` (${source.problems.length} slice${source.problems.length === 1 ? '' : 's'} couldn't be read)`
        : ''
    this.resolve('sample')
    this.say(`Sample set "${name}": ${sourceText(source)}${skipped}`)
    return undefined
  }

  /**
  Load the set the saved sound names. A set that has gone is said, and the
  sample wave falls back to saw.
  */
  private restoreSample(): void {
    const { sound } = this.bankValue
    if (sound.sample === undefined) {
      return
    }

    try {
      this.setSource(this.loadSource(sound.sample.set, sound.sample.mode))
    } catch (error) {
      // Kept for the sample wave to come back to; only said when it was
      // playing.
      if (sound.wave !== 'sample') {
        return
      }

      this.setSound({ ...sound, wave: 'saw' })
      this.problem(
        `Couldn't load the sample set "${sound.sample.set}" (${(error as Error).message}), so the bass plays saw. \` picks a set.`,
        'sample'
      )
    }
  }

  /**
  The set `sound`'s sample wave plays, at `sampleRate`, for an export: the set already playing when it's the same set at the same rate
  (its notes already made), else loaded afresh. Nothing for an oscillator
  wave; the reason when the set can't be loaded.
  */
  exportSource(
    sound: Sound,
    sampleRate: number
  ): { source?: SampleSource; problem?: string } {
    if (sound.wave !== 'sample' || sound.sample === undefined) {
      return {}
    }

    const live = this.source
    if (
      live?.name === sound.sample.set &&
      live.mode === sound.sample.mode &&
      live.instrument.sampleRate === sampleRate
    ) {
      return { source: live }
    }

    return sourceForSound(sound, {
      directory: this.sampleFolder,
      sampleRate,
    })
  }

  private loadSource(name: string, mode: SampleMode): SampleSource {
    return loadSampleSource(
      { set: name, mode },
      { directory: this.sampleFolder, sampleRate: this.engine.sampleRate }
    )
  }

  private setSource(source: SampleSource): void {
    this.source = source
    this.engine.voice.source = source
    this.warm(source)
  }

  /**
  Make the set's sound for every note ahead of time, a note at a time, so a
  note played for the first time doesn't hold up the sound. The notes in
  the patterns go first.
  */
  private warm(source: SampleSource): void {
    if (this.warmTimer !== undefined) {
      clearTimeout(this.warmTimer)
      this.warmTimer = undefined
    }

    const used = this.bankValue.patterns.flatMap((pattern) =>
      pattern.steps.filter((step) => step.on).flatMap((step) => stepNotes(step))
    )
    const notes = [
      ...new Set([
        ...used,
        ...Array.from(
          { length: HIGHEST_NOTE - LOWEST_NOTE + 1 },
          (_, index) => LOWEST_NOTE + index
        ),
      ]),
    ].filter((note) => sourcePlays(source, note))
    const next = () => {
      this.warmTimer = undefined
      const note = notes.shift()
      if (note === undefined || this.source !== source) {
        return
      }

      source.instrument.soundFor(note)
      this.warmTimer = setTimeout(next, 5)
      this.warmTimer.unref?.()
    }

    this.warmTimer = setTimeout(next, 5)
    this.warmTimer.unref?.()
  }

  setSound(sound: Sound): void {
    this.engine.voice.sound = sound
    this.update({ ...this.bankValue, sound })
  }

  // Messages

  /**
  Show a notice: it fades after a few seconds, and playing notes doesn't
  wipe it. With nothing, take the notice showing down.
  */
  say(message: string | undefined, { short }: { short?: string } = {}): void {
    if (message === undefined) {
      this.messages.clearNotice()
      return
    }

    this.messages.notice(message, { short })
  }

  /**
  Show a problem: it stays until Esc, or until `resolve(id)` says it has
  cleared, and the help lists it while it stands.
  */
  problem(text: string, id: string, short?: string): void {
    this.messages.problem(text, { id, short })
  }

  resolve(id: string): void {
    this.messages.resolve(id)
  }

  /**
  The line the message line shows now, a problem's or a notice's.
  */
  get message(): string | undefined {
    return this.messages.current()?.text
  }

  changed(): void {
    this.state = this.makeState()
    for (const listener of this.listeners) {
      listener()
    }
  }

  dispose(): void {
    if (this.poll !== undefined) {
      clearInterval(this.poll)
    }

    if (this.warmTimer !== undefined) {
      clearTimeout(this.warmTimer)
    }

    this.sync?.close()
    this.sync = undefined
    this.hearSet(undefined)
    this.stopPreview()
    this.engine.stop()
    this.listeners.clear()
  }

  /**
  The step heard now: the newest step that started at or before the frame
  reaching the speakers.
  */
  heardStep(): number | undefined {
    if (!this.playing) {
      return undefined
    }

    const heard = this.output.heardFrame()
    let found: number | undefined
    for (const start of this.engine.started) {
      if (start.frame <= heard) {
        found = start.index
      }
    }

    return found
  }

  /**
  For sync: the engine and the output, to place bars.
  */
  syncText(room = 40): string | undefined {
    return this.sync?.status(room)
  }

  /**
  The MIDI notes heard now: the line's and the keys'.
  */
  get sounding(): number[] {
    const { muted, line, keys } = this.engine
    return muted ? [] : [...line.notes, ...keys.notes]
  }

  private filterPosition(): number {
    const { voice: line, solo } = this.engine
    const voice = line.sounding ? line : solo
    const hertz = voice.cutoffNow
    return hertz <= 0 || !voice.sounding
      ? this.bankValue.sound.cutoff
      : Math.min(1, Math.max(0, Math.log(hertz / 40) / Math.log(200)))
  }

  /**
  The step a note played now belongs on: the step nearest the moment heard,
  the next one if it's closer.
  */
  private recordStep():
    { index: number; upcoming: boolean; frame: number } | undefined {
    const heard = this.output.heardFrame()
    const { started } = this.engine
    let best:
      | { index: number; distance: number; upcoming: boolean; frame: number }
      | undefined
    for (const start of started) {
      const distance = Math.abs(start.frame - heard)
      if (best === undefined || distance < best.distance) {
        best = {
          index: start.index,
          distance,
          upcoming: false,
          frame: start.frame,
        }
      }
    }

    // The first step after a count-in, when the key went down just before
    // it.
    const { downbeat } = this.engine
    if (best === undefined && downbeat !== undefined) {
      const distance = Math.abs(downbeat.frame - heard)
      return distance < this.engine.stepFrames / 2
        ? { index: downbeat.index, upcoming: true, frame: downbeat.frame }
        : undefined
    }

    // The step still to come, when the key went down just before it.
    const last = started.at(-1)
    if (last !== undefined) {
      const next = last.frame + this.engine.stepFrames
      if (best === undefined || Math.abs(next - heard) < best.distance) {
        best = {
          index: (last.index + 1) % this.pattern.length,
          distance: Math.abs(next - heard),
          upcoming: true,
          frame: next,
        }
      }
    }

    return best
  }

  private writeNote(
    index: number,
    note: number,
    accent: boolean,
    slide = false
  ): void {
    if (index >= MAX_STEPS) {
      return
    }

    const step = this.pattern.steps[index]!
    this.history.add({ pattern: this.bankValue.current, index, step })
    this.replacePattern(
      putStep(this.pattern, index, stepOf([note], { accent, slide }))
    )
  }

  private editStep(index: number, change: Partial<Step>): void {
    const step = this.pattern.steps[index]!
    this.history.add({ pattern: this.bankValue.current, index, step })
    this.replacePattern(setStep(this.pattern, index, change))
  }

  private audition(notes: readonly number[], accent: boolean): void {
    if (this.playing) {
      return
    }

    const frame = this.output.playFrame()
    const [note] = notes
    if (note === undefined || notes.length > 1) {
      this.engine.strike(notes, accent, frame, this.engine.stepFrames)
      return
    }

    this.engine.noteDown(note, accent, frame)
    this.engine.noteUp(note, frame + this.engine.stepFrames)
  }

  /**
  How to take a change back, to end the line that reports it: nothing when
  `--undo 0` keeps no history.
  */
  private get takeBackHint(): string {
    return this.history.budget > 0
      ? `, ${keyLabel('takeBackNote')} takes back`
      : ''
  }

  /**
  Keep pattern `slot` as it is now, for Backspace to put back after a
  change to all of it.
  */
  private rememberPattern(
    slot: number,
    what: string,
    { cleared }: { cleared?: string } = {}
  ): void {
    this.history.add({
      pattern: slot,
      whole: this.bankValue.patterns[slot]!,
      cursor: this.cursorValue,
      what,
      ...(cleared !== undefined && { cleared }),
    })
  }

  /**
  Put back what a change holds, keep what was there in its place for the
  way back, and move the cursor to it. A change to another pattern goes to
  that pattern while the line is stopped, so the change can be seen, and
  names it while it plays. Returns what to say after "Took back" or
  "Brought back".
  */
  private swap(change: Recorded): string {
    if ('song' in change) {
      const now = this.bankValue.song
      this.update({ ...this.bankValue, song: change.song })
      change.song = now
      return change.cleared
    }

    const patterns = [...this.bankValue.patterns]
    const now = patterns[change.pattern]!
    let cursor: number
    let what: string
    if ('whole' in change) {
      patterns[change.pattern] = change.whole
      cursor = change.cursor
      what = change.what
      change.whole = now
      change.cursor = this.cursorValue
    } else {
      patterns[change.pattern] = putStep(now, change.index, change.step)
      cursor = change.index
      what = `step ${change.index + 1}`
      change.step = now.steps[change.index]!
    }

    this.update({ ...this.bankValue, patterns })
    const elsewhere = change.pattern !== this.bankValue.current
    if (elsewhere && !this.playing && !this.songModeValue) {
      this.queuedValue = undefined
      this.selectNow(change.pattern)
    }

    if (change.pattern === this.bankValue.current) {
      this.cursorValue = Math.min(cursor, this.pattern.length - 1)
      this.changed()
    }

    const named = `pattern ${change.pattern + 1}`
    return elsewhere && !what.includes(named) ? `${what} in ${named}` : what
  }

  private replacePattern(pattern: Pattern): void {
    const patterns = [...this.bankValue.patterns]
    patterns[this.bankValue.current] = pattern
    this.update({ ...this.bankValue, patterns })
  }

  private update(bank: Bank): void {
    this.bankValue = bank
    this.onBankChange?.(bank)
    this.changed()
  }

  private makeState(): MachineState {
    return {
      bank: this.bankValue,
      playing: this.playing,
      recording: this.recordingValue,
      countingIn: this.countingIn(),
      barWait: this.waitingForBar(),
      stepEntry: this.stepEntryValue,
      step: this.heardStep(),
      cursor: this.cursorValue,
      octave: this.octaveValue,
      chords: this.chords,
      click: this.engine.click,
      muted: this.engine.muted,
      playingOn: this.playingOn,
      queued: this.queuedValue,
      songMode: this.songModeValue,
      songPosition:
        this.songModeValue && this.songIndex >= 0 ? this.songIndex : undefined,
      message: this.message,
      sound: this.output.sound,
      filter: this.filterPosition(),
      sync: this.sync?.status(40),
      sample:
        this.source === undefined
          ? undefined
          : {
              name: this.source.name,
              mode: this.source.mode,
              text: sourceText(this.source),
              lowest: this.source.lowest,
              highest: this.source.highest,
            },
    }
  }
}
