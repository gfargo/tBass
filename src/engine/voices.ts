import { MAX_CHORD } from '../pattern.js'
import { BassVoice } from './voice.js'

/**
Seconds the level takes to settle as notes join a chord or leave it.
*/
const LEVEL_SECONDS = 0.01

const byNote = (a: BassVoice, b: BassVoice): number =>
  (a.note ?? 0) - (b.note ?? 0)

/**
A bass voice for each note of a chord. One note plays on the first voice alone,
just as that voice sounds by itself. With more, each has a filter, envelope
and drive of its own, and they are turned down together so that a chord is
about as loud as a note.
*/
export class VoiceGroup {
  /**
  The voice single notes play on. The others take their sound, sample set and
  pitch wheel from it.
  */
  readonly first: BassVoice
  private readonly voices: readonly BassVoice[]
  /**
  The voices keys took, the one taken longest ago first.
  */
  private pressed: BassVoice[] = []
  private gain = 1
  private target = 1
  private readonly settle: number
  private scratch = new Float32Array(2048)

  constructor(sampleRate: number) {
    this.first = new BassVoice(sampleRate)
    this.voices = [
      this.first,
      ...Array.from({ length: MAX_CHORD - 1 }, () => new BassVoice(sampleRate)),
    ]
    this.settle = 1 - Math.exp(-1 / (LEVEL_SECONDS * sampleRate))
  }

  /**
  The notes held, lowest first.
  */
  get notes(): number[] {
    return this.voices
      .map((voice) => voice.note)
      .filter((note) => note !== undefined)
      .toSorted((a, b) => a - b)
  }

  get sounding(): boolean {
    return this.voices.some((voice) => voice.sounding)
  }

  /**
  Play `notes` together, in place of any held.
  */
  play(notes: readonly number[], accent: boolean, bends = false): void {
    this.match()
    const fresh = !this.sounding
    for (const [index, voice] of this.voices.entries()) {
      const note = notes[index]
      if (note === undefined) {
        voice.noteOff()
      } else {
        voice.noteOn(note, accent, bends)
      }
    }

    this.level(fresh)
  }

  /**
  Go on to `notes` from those held. A note in both is held on, and the rest
  glide, lowest to lowest. Where the chords aren't the same size, notes left
  over start or end.
  */
  slide(notes: readonly number[], accent: boolean, bends = false): void {
    const held = this.voices.filter((voice) => voice.note !== undefined)
    if (held.length === 0) {
      this.play(notes, accent, bends)
      return
    }

    this.match()
    const from = held
      .filter((voice) => !notes.includes(voice.note!))
      .toSorted(byNote)
    for (const note of notes) {
      const voice =
        held.find((each) => each.note === note) ??
        from.shift() ??
        this.voices.find((each) => each.note === undefined)
      if (voice?.note === undefined) {
        voice?.noteOn(note, accent, bends)
      } else {
        voice.slideTo(note, accent, bends)
      }
    }

    for (const voice of from) {
      voice.noteOff()
    }

    this.level()
  }

  /**
  Play `note` with any others held, until `release`. Past the most a chord
  holds, it takes the voice of the key pressed longest ago.
  */
  press(note: number, accent: boolean, bends = false): void {
    this.match()
    const fresh = !this.sounding
    const voice =
      this.voices.find((each) => each.note === note) ??
      this.voices.find((each) => !each.sounding) ??
      this.voices.find((each) => each.note === undefined) ??
      this.pressed[0] ??
      this.first
    this.pressed = [...this.pressed.filter((each) => each !== voice), voice]
    voice.noteOn(note, accent, bends)
    this.level(fresh)
  }

  /**
  Let go of `note`, if it is held.
  */
  release(note: number): void {
    for (const voice of this.voices) {
      if (voice.note === note) {
        voice.noteOff()
      }
    }

    this.level()
  }

  /**
  Let go of every note.
  */
  off(): void {
    for (const voice of this.voices) {
      voice.noteOff()
    }
  }

  silence(): void {
    for (const voice of this.voices) {
      voice.silence()
    }
  }

  /**
  Add `count` samples into `out` from `offset`.
  */
  render(out: Float32Array, offset: number, count: number): void {
    const more = this.voices.some(
      (voice) => voice !== this.first && voice.sounding
    )
    if (!more && this.gain === 1) {
      this.first.render(out, offset, count)
      return
    }

    this.match()
    if (this.scratch.length < count) {
      this.scratch = new Float32Array(count)
    }

    const { scratch } = this
    scratch.fill(0, 0, count)
    for (const voice of this.voices) {
      voice.render(scratch, 0, count)
    }

    for (let index = 0; index < count; index++) {
      this.gain += (this.target - this.gain) * this.settle
      if (Math.abs(this.target - this.gain) < 1e-4) {
        this.gain = this.target
      }

      out[offset + index]! += scratch[index]! * this.gain
    }
  }

  /**
  Turn down for as many notes as are held: at once from silence, and smoothly
  while some sound. With none held it stays, as they ring out.
  */
  private level(now = false): void {
    const held = this.voices.filter((voice) => voice.note !== undefined).length
    if (held > 0) {
      this.target = 1 / Math.sqrt(held)
    }

    if (now) {
      this.gain = this.target
    }
  }

  private match(): void {
    const { sound, source, bend } = this.first
    for (const voice of this.voices) {
      voice.sound = sound
      voice.source = source
      voice.bend = bend
    }
  }
}
