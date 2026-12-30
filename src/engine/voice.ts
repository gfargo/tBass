import { frequencyNote } from '@gfargo/tsoundkit/instrument'
import { blep, fastTanh } from '@gfargo/tsoundkit/synth'
import {
  cutoffHertz,
  decaySeconds,
  DEFAULT_SOUND,
  type Sound,
} from '../sound.js'
import { noteFrequency } from '../pattern.js'
import type { SampleSource } from '../samples.js'

/**
Seconds a slide takes to reach the next note (to about two thirds of the
way, then on to the rest).
*/
export const GLIDE_SECONDS = 0.045
const ATTACK_SECONDS = 0.003
const RELEASE_SECONDS = 0.012
/**
How long knob changes take to settle, so a sweep is smooth and a jump
doesn't click.
*/
const KNOB_SECONDS = 0.012
/**
Octaves the filter envelope can open the cutoff by at full env mod, and
the extra an accent adds.
*/
const ENV_OCTAVES = 5.5
const ACCENT_OCTAVES = 2.2
const ACCENT_DECAY_SECONDS = 0.18
const NORMAL_LEVEL = 0.62
const ACCENT_LEVEL = 1
/**
How the voice is mixed: low enough that a resonant, driven note leaves
room under the limiter.
*/
const OUTPUT_GAIN = 0.42

/**
What a note without an accent is multiplied by on its way out, before the
filter and drive shape it: the sample set picker plays its previews at
this level, so a set sounds as loud there as it does once it's loaded.
*/
export const PLAIN_NOTE_GAIN = NORMAL_LEVEL * OUTPUT_GAIN

/**
A smoothing step for one-pole filters: how much of the gap closes each
sample for a time constant of `seconds`.
*/
const coefficient = (seconds: number, sampleRate: number): number =>
  1 - Math.exp(-1 / Math.max(1, seconds * sampleRate))

/**
A monophonic bass voice: one oscillator (saw or square) into a four-pole
low-pass filter with resonance, an envelope that opens the filter on each
new note, accents that hit harder and open it further, slides that glide
between notes without starting the envelope again, and drive after the
filter. Everything is worked out sample by sample, so a knob turned while
the line plays is heard at once.

With the `sample` wave and a `source`, a sample set takes the
oscillator's place and goes through the same filter, envelope, accent and
drive. Each note starts the set's sound made for that note, and a slice
with a loop goes round it for as long as the note lasts. A slide keeps
the sound going and bends it to the next note as it plays (in `keys` mode,
where each note is its own slice, it moves to the next note's slice
instead). A note the set doesn't reach is silent.
*/
export class BassVoice {
  sound: Sound = DEFAULT_SOUND
  /**
  The sample set the `sample` wave plays. Without one, that wave plays saw.
  */
  source: SampleSource | undefined
  /**
  The cutoff the filter is at right now, in hertz, with the envelope on
  it. For the screen.
  */
  cutoffNow = 0
  private phase = 0
  private frequency = noteFrequency(36)
  private target = noteFrequency(36)
  /**
  Where the pitch wheel is, in semitones. Only notes played on the keys
  follow it, easing to it as the knobs do; the line stays on pitch.
  */
  bend = 0
  private bends = false
  private bendNow = 0
  private gate = false
  private level = 0
  private peak = NORMAL_LEVEL
  private envelope = 0
  private envelopeFall: number
  private accent = 0
  /**
  Builds up over accents close together, so a run of them climbs.
  */
  private charge = 0
  private readonly stages = [0, 0, 0, 0]
  /**
  The sample sound playing, the note it was made for, and where in it the
  voice is (between samples, as a slide bends it).
  */
  private buffer: Float32Array | undefined
  private bufferNote = 0
  /**
  Where the sample sound goes round again from once it reaches its end, for
  a slice with a loop.
  */
  private bufferLoop: number | undefined
  /**
  The gain and mode of the set the sound came from, so a note keeps its
  level and playback when another set is picked as it rings.
  */
  private bufferGain = 1
  private bufferKeys = false
  private position = 0
  private readonly smooth: Record<
    'cutoff' | 'resonance' | 'envMod' | 'drive',
    number
  >

  private readonly glide: number
  private readonly attack: number
  private readonly release: number
  private readonly knob: number
  private readonly accentFall: number
  private readonly chargeFall: number

  constructor(readonly sampleRate: number) {
    this.glide = coefficient(GLIDE_SECONDS, sampleRate)
    this.attack = coefficient(ATTACK_SECONDS, sampleRate)
    this.release = coefficient(RELEASE_SECONDS, sampleRate)
    this.knob = coefficient(KNOB_SECONDS, sampleRate)
    this.accentFall = Math.exp(-1 / (ACCENT_DECAY_SECONDS * sampleRate))
    this.chargeFall = Math.exp(-1 / (0.5 * sampleRate))
    this.envelopeFall = this.decayFor(this.sound.decay)
    this.smooth = {
      cutoff: this.sound.cutoff,
      resonance: this.sound.resonance,
      envMod: this.sound.envMod,
      drive: this.sound.drive,
    }
  }

  get sounding(): boolean {
    return this.gate || this.level > 1e-4
  }

  /**
  The MIDI note held, or the one it slides to. Undefined once let go.
  */
  get note(): number | undefined {
    return this.gate ? Math.round(frequencyNote(this.target)) : undefined
  }

  /**
  Start a note: on pitch at once, and the filter envelope starts again
  from the top. Only a slide glides. With `bends` it follows the pitch wheel.
  */
  noteOn(note: number, accent: boolean, bends = false): void {
    this.target = noteFrequency(note)
    this.frequency = this.target
    this.bends = bends
    this.bendNow = bends ? this.bend : 0

    this.startSample(note)

    // A note starting from silence starts its wave from the same place, so
    // every hit sounds alike.
    if (this.level < 1e-3) {
      this.phase = 0
    }

    this.gate = true
    this.peak = accent ? ACCENT_LEVEL : NORMAL_LEVEL
    this.envelope = 1
    this.envelopeFall = this.decayFor(accent ? 0 : this.sound.decay)
    if (!accent) {
      return
    }

    this.accent = 1
    this.charge = Math.min(1, this.charge + 0.35)
  }

  /**
  Glide to a new note without starting the envelope again: the note before
  slid into this one.
  */
  slideTo(note: number, accent: boolean, bends = false): void {
    if (!this.gate) {
      this.noteOn(note, accent, bends)
      return
    }

    this.bends = bends
    this.target = noteFrequency(note)
    this.peak = accent ? ACCENT_LEVEL : NORMAL_LEVEL
    if (accent) {
      this.accent = Math.max(this.accent, 0.6)
    }

    this.slideSample(note)
  }

  noteOff(): void {
    this.gate = false
  }

  /**
  Stop at once, fading over a few milliseconds.
  */
  silence(): void {
    this.gate = false
    this.envelope = 0
    this.accent = 0
  }

  /**
  Whether the sample set plays in place of the oscillator.
  */
  get sampling(): boolean {
    return this.sound.wave === 'sample' && this.source !== undefined
  }

  /**
  Start the sample sound for `note`, from its beginning.
  */
  private startSample(note: number): void {
    this.position = 0
    this.bufferNote = note
    const held = this.sampling
      ? this.source!.instrument.noteFor(note)
      : undefined
    this.buffer = held?.sound
    this.bufferLoop = held?.loopFrom
    this.bufferGain = this.source?.gain ?? 1
    this.bufferKeys = this.source?.mode === 'keys'
  }

  /**
  A slide to `note`: the sound playing bends there as the pitch glides, or
  in `keys` mode the note's own slice takes over. A note the set doesn't
  reach goes silent.
  */
  private slideSample(note: number): void {
    if (!this.sampling) {
      return
    }

    const { source } = this
    if (source!.mode === 'keys' || this.buffer === undefined) {
      this.startSample(note)
      return
    }

    if (note < source!.lowest || note > source!.highest) {
      this.buffer = undefined
    }
  }

  /**
  The next sample of the sample sound, read between samples at the rate
  the glide and the pitch wheel (`bent`, as a ratio) ask for. A sound with a loop goes round it; one without is
  silence once it has run out.
  */
  private sampleWave(bent: number): number {
    const { buffer, bufferLoop } = this
    if (buffer === undefined) {
      return 0
    }

    if (bufferLoop !== undefined) {
      const loop = buffer.length - bufferLoop
      while (this.position >= buffer.length) {
        this.position -= loop
      }
    }

    const at = Math.floor(this.position)
    const next =
      at + 1 < buffer.length
        ? buffer[at + 1]
        : bufferLoop === undefined
          ? undefined
          : buffer[bufferLoop]
    if (next === undefined) {
      this.buffer = undefined
      return 0
    }

    const fraction = this.position - at
    const value = buffer[at]! + (next - buffer[at]!) * fraction
    this.position +=
      bent *
      (this.bufferKeys ? 1 : this.frequency / noteFrequency(this.bufferNote))
    return value * this.bufferGain
  }

  /**
  Add `count` samples of the voice into `out` from `offset`.
  */
  render(out: Float32Array, offset: number, count: number): void {
    if (count <= 0 || (!this.sounding && this.level === 0)) {
      return
    }

    const { sampleRate, sound } = this
    const nyquistLimit = sampleRate * 0.45
    const { smooth } = this
    const square = sound.wave === 'square'
    const { sampling } = this
    const decayFall = this.decayFor(sound.decay)
    for (let index = offset; index < offset + count; index++) {
      smooth.cutoff += (sound.cutoff - smooth.cutoff) * this.knob
      smooth.resonance += (sound.resonance - smooth.resonance) * this.knob
      smooth.envMod += (sound.envMod - smooth.envMod) * this.knob
      smooth.drive += (sound.drive - smooth.drive) * this.knob

      // Pitch: slide toward the target in equal steps of pitch.
      this.frequency *= (this.target / this.frequency) ** this.glide
      this.bendNow += ((this.bends ? this.bend : 0) - this.bendNow) * this.knob
      const bent = this.bendNow === 0 ? 1 : 2 ** (this.bendNow / 12)
      const increment = (this.frequency * bent) / sampleRate

      // The wave.
      let wave = sampling
        ? this.sampleWave(bent)
        : 2 * this.phase - 1 - blep(this.phase, increment)
      if (square && !sampling) {
        let half = this.phase + 0.5
        if (half >= 1) {
          half -= 1
        }

        wave -= 2 * half - 1 - blep(half, increment)
      }

      this.phase += increment
      if (this.phase >= 1) {
        this.phase -= 1
      }

      // Envelopes.
      const amp = this.gate ? this.peak : 0
      this.level +=
        (amp - this.level) * (this.gate ? this.attack : this.release)
      // An accent's envelope is quick; between accents the decay knob
      // follows a turn at once.
      this.envelope *= this.accent > 0.05 ? this.envelopeFall : decayFall
      this.accent *= this.accentFall
      this.charge *= this.chargeFall

      // Filter: the knob, opened by the envelope and the accent.
      const octaves =
        this.envelope * smooth.envMod * ENV_OCTAVES +
        this.accent * (ACCENT_OCTAVES + this.charge * 1.4)
      const cutoff = Math.min(
        nyquistLimit,
        cutoffHertz(smooth.cutoff) * 2 ** octaves
      )
      const filtered = this.ladder(wave, cutoff, smooth.resonance, smooth.drive)

      // Drive after the filter, level-matched so turning it up adds grit
      // more than volume.
      const pre = 1 + smooth.drive * 9
      const driven = fastTanh(filtered * pre) / fastTanh(pre) ** 0.6

      out[index]! += driven * this.level * OUTPUT_GAIN
      this.cutoffNow = cutoff

      // Done ringing: rest until the next note, starting from silence.
      // Checked each sample, so where the blocks fall changes nothing.
      if (!this.gate && this.level < 1e-5) {
        this.level = 0
        this.stages.fill(0)
        return
      }
    }
  }

  /**
  One sample of the four-pole filter: four one-pole stages solved together
  with their feedback (no sample of delay in the loop, so it tracks fast
  sweeps and stays in tune), with soft clipping on the way in so high
  resonance growls rather than bursts.
  */
  private ladder(
    input: number,
    cutoff: number,
    resonance: number,
    drive: number
  ): number {
    const g = Math.tan((Math.PI * cutoff) / this.sampleRate)
    const gain = g / (1 + g)
    const { stages } = this
    const k = resonance * 3.95
    const g2 = gain * gain
    const total =
      g2 * gain * stages[0]! + g2 * stages[1]! + gain * stages[2]! + stages[3]!
    const sigma = total / (1 + g)
    const feedback = (input * (1 + drive * 0.5) - k * sigma) / (1 + k * g2 * g2)
    let x = fastTanh(feedback)
    for (let stage = 0; stage < 4; stage++) {
      const v = (x - stages[stage]!) * gain
      const y = v + stages[stage]!
      stages[stage] = y + v
      x = y
    }

    // Resonance thins the low end; give some of it back.
    return x * (1 + resonance * 0.9)
  }

  private decayFor(knob: number): number {
    const seconds = knob <= 0 ? ACCENT_DECAY_SECONDS : decaySeconds(knob)
    return Math.exp(-1 / (seconds * this.sampleRate))
  }
}
