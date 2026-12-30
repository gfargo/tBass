import type { MidiGroup, MidiInputEvent } from '@gfargo/tsoundkit/midi-input'
import { foldNote } from './pattern.js'
import { KNOBS, type Knob } from './sound.js'

/**
The parts of a MIDI controller that play tBass, unless the `midi` setting
names others: drum pads would sound as bass notes nobody asked for. A fader
is the volume, which `followJam` sees to.
*/
export const MIDI_PARTS: readonly MidiGroup[] = [
  'keys',
  'knobs',
  'faders',
  'buttons',
]

/**
How far the pitch wheel bends, each way, in semitones: what most synths do.
*/
export const BEND_RANGE = 2

/**
A MIDI key struck harder than this is an accent: about halfway between the
plain and accented notes of a MIDI export, and just over the 100 that
keyboards without velocity send.
*/
export const ACCENT_VELOCITY = 100

/**
What the controllers MIDI sets aside for a filter turn, on a device whose
knobs aren't known.
*/
const STANDARD_KNOBS: Partial<Record<number, Knob>> = {
  71: 'resonance',
  74: 'cutoff',
}

/**
The knob a control turns. A known controller's knobs turn the ones on the
screen, in the same order from the left. They go by their place, not the
number they send: what one keyboard's first fader sends is resonance on
another, so its faders, buttons and wheels turn nothing.
*/
const knobFor = ({
  control,
  controller,
}: Extract<MidiInputEvent, { type: 'control' }>): Knob | undefined =>
  control === undefined
    ? STANDARD_KNOBS[controller]
    : control.kind === 'knob' && control.number !== undefined
      ? KNOBS[control.number - 1]
      : undefined

/**
What tBass does for a MIDI event.
*/
export type MidiAction =
  | {
      readonly type: 'play'
      readonly key: string
      readonly note: number
      readonly accent: boolean
    }
  | { readonly type: 'release'; readonly key: string }
  | { readonly type: 'knob'; readonly knob: Knob; readonly value: number }
  | { readonly type: 'bend'; readonly semitones: number }

/**
What a MIDI event does, or undefined for nothing: the one place that says
which keys, pads and knobs do what. Drum pads only get here when the `midi`
setting asks for them, and play as keys do. One voice that each new key takes
over has nothing for a pedal to hold. A controller's buttons are the
machine's `pressButton`.
*/
export const midiAction = (event: MidiInputEvent): MidiAction | undefined => {
  switch (event.type) {
    case 'noteOn': {
      return {
        type: 'play',
        key: event.key,
        note: foldNote(event.note),
        accent: event.velocity > ACCENT_VELOCITY,
      }
    }

    case 'noteOff': {
      return { type: 'release', key: event.key }
    }

    case 'control': {
      const knob = knobFor(event)
      return knob === undefined
        ? undefined
        : { type: 'knob', knob, value: event.value / 127 }
    }

    case 'pitchBend': {
      return { type: 'bend', semitones: event.value * BEND_RANGE }
    }

    case 'pedal': {
      return undefined
    }
  }
}
