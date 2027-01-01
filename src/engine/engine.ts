import { clickSounds } from '@gfargo/tsoundkit/click'
import {
  GATE,
  stepNotes,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  type Pattern,
  type Step,
} from '../pattern.js'
import type { SampleSource } from '../samples.js'
import { DEFAULT_SOUND, type Sound } from '../sound.js'
import type { BassVoice } from './voice.js'
import { VoiceGroup } from './voices.js'

export const CHANNELS = 2

/**
The tempos a line can play at.
*/
export const MIN_TEMPO = 40
export const MAX_TEMPO = 240
export const DEFAULT_TEMPO = 120

export const clampTempo = (tempo: number): number =>
  Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Math.round(tempo * 10) / 10))

/**
Swing, as the share of a pair of steps the first one gets: 50% is straight.
*/
export const SWINGS = [0.5, 0.54, 0.58, 0.62, 0.66] as const

/**
A step that started playing: which, when (engine frame) and where in the
bar.
*/
export type StepStart = {
  readonly frame: number
  /**
  The step in the pattern.
  */
  readonly index: number
  /**
  Steps since play started.
  */
  readonly count: number
}

/**
Seconds a preview takes to fade out when it's stopped, so it doesn't
click.
*/
const PREVIEW_STOP_SECONDS = 0.005

/**
A sound heard on its own over the line, such as a sample set the picker
moved to: the frame it starts at, and the frame it fades out by once it's
stopped.
*/
type PreviewVoice = {
  readonly sound: Float32Array
  readonly start: number
  readonly end?: number
}

/**
`keep` marks a note from the keyboard, which stop leaves in place so a key
let go just before stop still ends its note.
*/
type Event = { frame: number; run: () => void; keep?: boolean }

/**
The whole instrument behind the stream: the step sequencer, the bass voice
and the click. The sequencer runs inside `render`, so every step lands on
its exact frame however busy the screen is, and a knob turned while it
plays is heard on the next few milliseconds of sound.
*/
export class BassEngine {
  /**
  The next frame `render` produces.
  */
  frame = 0
  readonly voice: BassVoice
  /**
  `voice` and those that play the other notes of the line's chords.
  */
  readonly line: VoiceGroup
  /**
  The keys' own voice, with the same sound and knobs, so a solo plays over
  the line rather than in place of it.
  */
  readonly solo: BassVoice
  /**
  `solo` and those that play the other keys held, with `chords` on.
  */
  readonly keys: VoiceGroup
  /**
  Whether keys held together sound together. Otherwise each new key takes over
  from the one before.
  */
  chords = false
  /**
  A third voice for the keys while the sample set picker is open: it plays
  the set marked there, through the voice's own knobs, over the line and
  the voice. It plays only with a `source`.
  */
  readonly hearing: BassVoice
  private readonly hearingKeys: VoiceGroup
  click = false
  /**
  Whether the sound is off. The line plays on behind it, unheard.
  */
  muted = false
  /**
  How much is heard, fading over a block as the sound goes off or on.
  */
  private level = 1
  clickVolume = 0.55
  /**
  The pattern to play, read at each step so edits are heard at once.
  */
  pattern: () => Pattern
  /**
  Asked at the end of each pass of the pattern: switch to another one.
  */
  onPatternEnd?: () => void
  /**
  Asked as each step is reached: true leaves the step out this once, for a
  note recorded just before it that is already sounding, and notes leave out
  only those.
  */
  skipStep?: (index: number) => boolean | readonly number[]
  /**
  Each step as it starts, for the screen and for recording.
  */
  readonly started: StepStart[] = []
  private tempoValue = DEFAULT_TEMPO
  swing = 0.5
  private playingValue = false
  /**
  The next grid line (unswung) and the step that starts there.
  */
  private nextLine = 0
  private nextIndex = 0
  /**
  Steps since play started, below 0 while counting in.
  */
  private nextCount = 0
  /**
  The step play started on, and the grid line it fell on, once reached.
  */
  private firstIndex = 0
  private firstLine: number | undefined
  /**
  Steps of clicks before the pattern, when play started with a count-in.
  */
  private countInSteps = 0
  /**
  The frame the first line of this play fell on, a count-in click or a
  step, once it has been reached.
  */
  private firstSoundLine: number | undefined
  /**
  The voice is held over from a step that slides.
  */
  private holding = false
  private events: Event[] = []
  private readonly clicks: { high: Float32Array; low: Float32Array }
  private clickVoices: Array<{ sound: Float32Array; at: number }> = []
  /**
  The preview playing, and any still fading out after a newer one came.
  */
  private previews: PreviewVoice[] = []
  /**
  The first frame of the block being rendered, which a click's place in the
  block is counted from.
  */
  private blockStart = 0
  private mono = new Float32Array(2048)
  /**
  A note held from the keyboard on the line's voice, as while recording,
  for which no step should be cut off.
  */
  private live: number | undefined
  /**
  The note held on the solo voice.
  */
  private soloLive: number | undefined
  /**
  The sound the hearing voice last took the knobs from.
  */
  private hearingSound: Sound | undefined

  constructor(
    readonly sampleRate: number,
    pattern: () => Pattern,
    sound: Sound = DEFAULT_SOUND
  ) {
    this.line = new VoiceGroup(sampleRate)
    this.voice = this.line.first
    this.voice.sound = sound
    this.keys = new VoiceGroup(sampleRate)
    this.solo = this.keys.first
    this.solo.sound = sound
    this.hearingKeys = new VoiceGroup(sampleRate)
    this.hearing = this.hearingKeys.first
    this.pattern = pattern
    this.clicks = clickSounds(sampleRate)
  }

  /**
  Where the pitch wheel is, in semitones. It bends the keys, not the line.
  */
  get bend(): number {
    return this.voice.bend
  }

  set bend(semitones: number) {
    this.voice.bend = semitones
    this.solo.bend = semitones
    this.hearing.bend = semitones
  }

  get tempo(): number {
    return this.tempoValue
  }

  /**
  Frames in one step at the tempo.
  */
  get stepFrames(): number {
    return (60 / this.tempoValue / STEPS_PER_BEAT) * this.sampleRate
  }

  get playing(): boolean {
    return this.playingValue
  }

  /**
  The step that started last, if playing.
  */
  get current(): StepStart | undefined {
    return this.playingValue ? this.started.at(-1) : undefined
  }

  /**
  Change the tempo, keeping the place in the current step.
  */
  setTempo(tempo: number): void {
    const next = clampTempo(tempo)
    if (this.playingValue) {
      const left = (this.nextLine - this.frame) / this.stepFrames
      this.tempoValue = next
      this.nextLine = this.frame + Math.max(0, left) * this.stepFrames
    } else {
      this.tempoValue = next
    }
  }

  /**
  Start the pattern from step 1 at `frame`, or with `countIn` steps of
  clicks first: a click on each beat, louder on the first of the bar, then
  the pattern on the next line. The count-in clicks with the click off too.
  */
  start(frame = this.frame, index = 0, countIn = 0): void {
    this.playingValue = true
    this.nextLine = Math.max(frame, this.frame)
    this.nextIndex = index
    this.firstIndex = index
    this.firstLine = undefined
    this.countInSteps = Math.max(0, Math.round(countIn))
    this.nextCount = -this.countInSteps
    this.holding = false
    this.started.length = 0
    this.firstSoundLine = undefined
  }

  /**
  Where the first thing this play sounds falls, the first click of a
  count-in or else the first step, as an engine frame: where play waits for
  until then. It moves with the grid until that line is reached.
  */
  get firstSound(): number | undefined {
    return this.playingValue
      ? (this.firstSoundLine ?? this.nextLine)
      : undefined
  }

  /**
  The steps of clicks play started with, 0 for none.
  */
  get countIn(): number {
    return this.playingValue ? this.countInSteps : 0
  }

  /**
  Where the first step of the pattern falls after a count-in, while no step
  of it has started yet: its frame (unswung grid line) and its index.
  */
  get downbeat(): { frame: number; index: number } | undefined {
    if (!this.playingValue || this.started.length > 0) {
      return undefined
    }

    const frame =
      this.nextCount <= 0
        ? this.nextLine - this.nextCount * this.stepFrames
        : this.firstLine
    return frame === undefined ? undefined : { frame, index: this.firstIndex }
  }

  stop(): void {
    this.playingValue = false
    this.events = this.events.filter((event) => event.keep)
    this.holding = false
    if (this.live === undefined) {
      this.line.off()
    }
  }

  /**
  Move the step grid so a bar starts at `frame`, for keeping in time with
  other apps. Steps keep their place in the pattern; only when the grid is
  more than half a step out does the bar's first step move too.
  */
  alignBar(frame: number): void {
    if (!this.playingValue) {
      return
    }

    const step = this.stepFrames
    // The grid line nearest the next one, and where it falls in the bar.
    const lines = Math.round((this.nextLine - frame) / step)
    this.nextLine = Math.max(this.frame, frame + lines * step)
    const inBar = ((lines % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR
    const position =
      ((this.nextCount % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR
    const off = inBar - position
    if (off === 0) {
      return
    }

    // Counting in, the count moves with the bar and the pattern waits for
    // it, still counting in.
    if (this.nextCount < 0) {
      let count = this.nextCount + off
      while (count >= 0) {
        count -= STEPS_PER_BAR
      }

      this.nextCount = count
      return
    }

    // The pattern moves with the bar, so its first step stays on the bar.
    const { length } = this.pattern()
    this.nextCount = this.nextCount + off < 0 ? inBar : this.nextCount + off
    this.nextIndex = (((this.nextIndex + off) % length) + length) % length
  }

  /**
  A note from the keyboard in place of the line, as one being recorded into
  it is: play `note` at `frame` until `noteUp`.
  */
  noteDown(note: number, accent: boolean, frame = this.frame): void {
    this.schedule(
      frame,
      () => {
        this.live = note
        if (this.voice.sounding && this.holding) {
          this.line.slide([note], accent, true)
        } else {
          this.line.play([note], accent, true)
        }
      },
      true
    )
  }

  /**
  Play `notes` together in place of the line at `frame`, for `frames`.
  */
  strike(
    notes: readonly number[],
    accent: boolean,
    frame: number,
    frames: number
  ): void {
    this.schedule(frame, () => {
      this.line.play(notes, accent)
    })
    this.schedule(frame + frames, () => {
      if (!this.playingValue && this.live === undefined) {
        this.line.off()
      }
    })
  }

  /**
  A note from the keyboard over the line, on a voice of its own: play `note`
  at `frame` until `noteUp`. With `chords` on it joins the keys held.
  */
  soloDown(note: number, accent: boolean, frame = this.frame): void {
    this.schedule(
      frame,
      () => {
        this.soloLive = note
        if (this.chords) {
          this.keys.press(note, accent, true)
        } else {
          this.keys.play([note], accent, true)
        }
      },
      true
    )
  }

  /**
  Go back to `note`, a key still down under the one just let go of: the voice
  that plays the keys glides to it.
  */
  noteBack(note: number, frame = this.frame): void {
    this.schedule(
      frame,
      () => {
        if (this.live !== undefined) {
          this.live = note
          this.line.slide([note], false, true)
        } else if (this.soloLive !== undefined) {
          this.soloLive = note
          this.keys.slide([note], false, true)
        }
      },
      true
    )
  }

  /**
  A key came up: its note ends on whichever voice holds it.
  */
  noteUp(note: number, frame = this.frame): void {
    this.schedule(
      frame,
      () => {
        if (this.live === note) {
          this.live = undefined
          this.line.off()
        }

        this.keys.release(note)
        if (this.soloLive === note) {
          this.soloLive = undefined
        }
      },
      true
    )
  }

  /**
  The set the keys play while the picker is open, or none: the keys play
  the voice's own sound again, and a note still ringing from the set stops.
  */
  hear(source: SampleSource | undefined): void {
    this.hearing.source = source
    if (source !== undefined) {
      return
    }

    this.hearingKeys.silence()
  }

  /**
  A note from the keyboard on the hearing voice, the set marked in the
  picker: play `note` at `frame` until `hearUp`.
  */
  hearDown(note: number, accent: boolean, frame = this.frame): void {
    this.schedule(
      frame,
      () => {
        if (this.chords) {
          this.hearingKeys.press(note, accent, true)
        } else {
          this.hearingKeys.play([note], accent, true)
        }
      },
      true
    )
  }

  hearUp(note: number, frame = this.frame): void {
    this.schedule(
      frame,
      () => {
        this.hearingKeys.release(note)
      },
      true
    )
  }

  /**
  Play `sound` once from `frame`, as it is, over the line and the keys, in
  place of the preview still sounding.
  */
  preview(sound: Float32Array, frame = this.frame): void {
    this.stopPreview()
    this.previews.push({
      sound,
      start: Math.max(this.frame, Math.round(frame)),
    })
  }

  /**
  Fade out the preview sounding, and drop one yet to start.
  */
  stopPreview(): void {
    const end = this.frame + this.previewStopFrames
    this.previews = this.previews
      .filter(
        (voice) =>
          voice.start < this.frame &&
          Math.min(voice.start + voice.sound.length, voice.end ?? Infinity) >
            this.frame
      )
      .map((voice) =>
        voice.end !== undefined && voice.end <= end ? voice : { ...voice, end }
      )
  }

  /**
  Whether a preview is playing or still to start.
  */
  get previewing(): boolean {
    return this.previews.some((voice) => voice.end === undefined)
  }

  private get previewStopFrames(): number {
    return Math.max(1, Math.round(PREVIEW_STOP_SECONDS * this.sampleRate))
  }

  /**
  Everything quiet now: the voice and anything waiting.
  */
  silence(): void {
    this.events = []
    this.live = undefined
    this.holding = false
    this.line.silence()
    this.soloLive = undefined
    this.keys.silence()
    this.hearingKeys.silence()
    this.clickVoices = []
    this.previews = []
  }

  private schedule(frame: number, run: () => void, keep = false): void {
    const at = Math.max(this.frame, Math.round(frame))
    let index = this.events.length
    while (index > 0 && this.events[index - 1]!.frame > at) {
      index--
    }

    this.events.splice(index, 0, { frame: at, run, keep })
  }

  /**
  A grid line is reached: play its step, with swing on every second one.
  */
  private gridLine(): void {
    this.firstSoundLine ??= this.nextLine
    if (this.nextCount < 0) {
      this.countLine()
      return
    }

    const pattern = this.pattern()
    if (this.nextIndex >= pattern.length) {
      this.nextIndex = 0
    }

    if (this.nextIndex === 0 && this.nextCount > 0) {
      this.onPatternEnd?.()
      // The pattern-end call may have stopped play.
      if (!this.playingValue) {
        return
      }
    }

    const at = this.nextLine
    const index = this.nextIndex
    const count = this.nextCount

    if (count === 0) {
      this.firstLine = at
    }

    const swung =
      count % 2 === 1 ? at + (this.swing - 0.5) * 2 * this.stepFrames : at
    this.schedule(swung, () => {
      this.playStep(index, count)
    })
    if (this.click && count % STEPS_PER_BEAT === 0) {
      const sound =
        count % STEPS_PER_BAR === 0 ? this.clicks.high : this.clicks.low
      this.clickVoices.push({ sound, at: Math.round(at) - this.blockStart })
    }

    this.nextLine += this.stepFrames
    this.nextCount++
    this.nextIndex = (index + 1) % Math.max(1, this.pattern().length)
  }

  /**
  A grid line of the count-in: a click on each beat, and no step.
  */
  private countLine(): void {
    const count = this.nextCount
    if (count % STEPS_PER_BEAT === 0) {
      const sound =
        count % STEPS_PER_BAR === 0 ? this.clicks.high : this.clicks.low
      this.clickVoices.push({
        sound,
        at: Math.round(this.nextLine) - this.blockStart,
      })
    }

    this.nextLine += this.stepFrames
    this.nextCount++
  }

  private playStep(index: number, count: number): void {
    const pattern = this.pattern()
    const step: Step | undefined =
      index < pattern.length ? pattern.steps[index] : undefined
    this.started.push({ frame: this.frame, index, count })
    if (this.started.length > 64) {
      this.started.splice(0, this.started.length - 64)
    }

    // A step already heard from the key that recorded it stays quiet. Asked
    // at every step, so a skip only ever waits on this one.
    const skip = this.skipStep?.(index) ?? false
    if (skip === true && this.live === undefined) {
      this.holding = false
      return
    }

    // A key held down on this voice plays in place of the line.
    if (this.live !== undefined) {
      return
    }

    const notes = step?.on
      ? stepNotes(step).filter(
          (note) => typeof skip === 'boolean' || !skip.includes(note)
        )
      : []
    if (step === undefined || notes.length === 0) {
      if (this.holding) {
        this.line.off()
        this.holding = false
      }

      return
    }

    if (this.holding) {
      this.line.slide(notes, step.accent)
    } else {
      this.line.play(notes, step.accent)
    }

    this.holding = step.slide
    if (!step.slide) {
      this.schedule(this.frame + GATE * this.stepFrames, () => {
        if (!this.holding && this.live === undefined) {
          this.line.off()
        }
      })
    }
  }

  private renderVoice(offset: number, count: number): void {
    this.line.render(this.mono, offset, count)
    this.solo.sound = this.voice.sound
    this.solo.source = this.voice.source
    this.keys.render(this.mono, offset, count)
    if (this.hearing.source === undefined) {
      return
    }

    // The hearing voice plays the sample wave through the knobs as they
    // are now.
    if (this.hearingSound !== this.voice.sound) {
      this.hearingSound = this.voice.sound
      this.hearing.sound = { ...this.voice.sound, wave: 'sample' }
    }

    this.hearingKeys.render(this.mono, offset, count)
  }

  /**
  The next `frames` frames, interleaved stereo.
  */
  render(frames: number): Float32Array {
    if (this.mono.length < frames) {
      this.mono = new Float32Array(frames)
    }

    const { mono } = this
    mono.fill(0, 0, frames)
    const from = this.frame
    const to = from + frames
    this.blockStart = from
    let cursor = from
    for (;;) {
      const lineAt = this.playingValue
        ? Math.max(cursor, Math.ceil(this.nextLine))
        : Infinity
      const eventAt = this.events[0]?.frame ?? Infinity
      const next = Math.min(lineAt, eventAt)
      if (next >= to) {
        break
      }

      this.renderVoice(cursor - from, next - cursor)
      cursor = next
      this.frame = cursor
      if (lineAt <= eventAt) {
        this.gridLine()
      } else {
        this.events.shift()!.run()
      }
    }

    this.renderVoice(cursor - from, to - cursor)
    this.frame = to

    // The click, on top.
    const kept: typeof this.clickVoices = []
    for (const voice of this.clickVoices) {
      const start = Math.max(0, voice.at)
      const end = Math.min(frames, voice.at + voice.sound.length)
      for (let index = start; index < end; index++) {
        mono[index]! += voice.sound[index - voice.at]! * this.clickVolume
      }

      voice.at -= frames
      if (voice.at + voice.sound.length > 0) {
        kept.push(voice)
      }
    }

    this.clickVoices = kept

    // A preview, on top too.
    const fade = this.previewStopFrames
    this.previews = this.previews.filter((voice) => {
      const stop = Math.min(
        voice.start + voice.sound.length,
        voice.end ?? Infinity
      )
      for (
        let at = Math.max(from, voice.start);
        at < Math.min(to, stop);
        at++
      ) {
        const gain =
          voice.end === undefined ? 1 : Math.min(1, (voice.end - at) / fade)
        mono[at - from]! += voice.sound[at - voice.start]! * gain
      }

      return stop > to
    })

    const output = new Float32Array(frames * CHANNELS)
    const level = this.muted ? 0 : 1
    const step = (level - this.level) / Math.max(1, frames)
    for (let index = 0; index < frames; index++) {
      const heard = mono[index]! * (this.level + step * (index + 1))
      output[index * 2] = heard
      output[index * 2 + 1] = heard
    }

    this.level = level

    return output
  }
}
