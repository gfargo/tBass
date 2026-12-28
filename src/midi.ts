import type { MidiInputEvent } from '@gfargo/tsoundkit/midi-input'
import { foldNote } from './pattern.js'
import type { Knob } from './sound.js'

/**
A MIDI key struck harder than this is an accent: about halfway between the
plain and accented notes of a MIDI export, and just over the 100 that
keyboards without velocity send.
*/
export const ACCENT_VELOCITY = 100

/**
Channel 10, counted from 0: drums in General MIDI, and where a keyboard's
drum pads usually play.
*/
const DRUM_CHANNEL = 9

/**
The knobs a MIDI keyboard's own knobs turn: the controllers MIDI sets aside
for a filter's cutoff and resonance.
*/
const MIDI_KNOBS: Partial<Record<number, Knob>> = {
  74: 'cutoff',
  71: 'resonance',
}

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

/**
What a MIDI event does, or undefined for nothing: the one place that says
which keys, pads and knobs do what. Drum pads aren't bass notes, one voice
that each new key takes over has nothing for a pedal to hold, and it has no
pitch bend.
*/
export const midiAction = (event: MidiInputEvent): MidiAction | undefined => {
  switch (event.type) {
    case 'noteOn': {
      return event.channel === DRUM_CHANNEL
        ? undefined
        : {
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
      const knob = MIDI_KNOBS[event.controller]
      return knob === undefined
        ? undefined
        : { type: 'knob', knob, value: event.value / 127 }
    }

    case 'pedal':
    case 'pitchBend': {
      return undefined
    }
  }
}
