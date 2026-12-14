/**
The bass voice's settings: the shape of the wave and the five knobs that
shape the filter and the tone. Knobs run from 0 to 1.
*/
export const WAVES = ['saw', 'square'] as const
export type Wave = (typeof WAVES)[number]

export const KNOBS = [
  'cutoff',
  'resonance',
  'envMod',
  'decay',
  'drive',
] as const
export type Knob = (typeof KNOBS)[number]

export type Sound = Readonly<Record<Knob, number>> & {
  readonly wave: Wave
}

export const DEFAULT_SOUND: Sound = {
  wave: 'saw',
  cutoff: 0.3,
  resonance: 0.55,
  envMod: 0.5,
  decay: 0.4,
  drive: 0.2,
}

/**
Each knob's name on screen, and the keys that turn it down and up.
*/
export const KNOB_INFO: Readonly<
  Record<Knob, { label: string; down: string; up: string }>
> = {
  cutoff: { label: 'Cutoff', down: 'q', up: 'w' },
  resonance: { label: 'Resonance', down: 'e', up: 'r' },
  envMod: { label: 'Env mod', down: 't', up: 'y' },
  decay: { label: 'Decay', down: 'u', up: 'i' },
  drive: { label: 'Drive', down: 'o', up: 'p' },
}

/**
How far one press turns a knob, and with Shift.
*/
export const KNOB_STEP = 0.02
export const KNOB_BIG_STEP = 0.1

export const clampKnob = (value: number): number =>
  Math.min(1, Math.max(0, Math.round(value * 1000) / 1000))

/**
The filter's cutoff in hertz for a knob value: 40 Hz to 8 kHz, evenly
spread in pitch so the knob sweeps smoothly by ear.
*/
export const cutoffHertz = (value: number): number =>
  40 * 200 ** Math.min(1.2, Math.max(0, value))

/**
How long the filter envelope takes to fall away, in seconds: 0.05 to 2.
*/
export const decaySeconds = (value: number): number => 0.05 * 40 ** value

/**
A knob's value as the screen shows it, in its own unit.
*/
export const knobText = (knob: Knob, value: number): string => {
  if (knob === 'cutoff') {
    const hertz = cutoffHertz(value)
    return hertz >= 1000
      ? `${(hertz / 1000).toFixed(1)} kHz`
      : `${Math.round(hertz)} Hz`
  }

  if (knob === 'decay') {
    const seconds = decaySeconds(value)
    return seconds >= 1
      ? `${seconds.toFixed(1)} s`
      : `${Math.round(seconds * 1000)} ms`
  }

  return `${Math.round(value * 100)}%`
}
