import type { KeyMap } from '@gfargo/tsoundkit/keymap'
import { DOUBLE_KEY, keysFor, labelFor } from './keys.js'
import { COLORS } from './theme.js'

const shared = (action: keyof KeyMap): readonly [string, string] => [
  keysFor(action),
  labelFor(action),
]

/**
Every key, grouped. The keys tBass shares with tPiano, tDrums and tBand
come from the shared key map (keys.ts). The `--help` text lists them too.
A function, so the keys are the ones the keys setting has put there.
*/
export const helpSections = (): ReadonlyArray<
  readonly [string, ReadonlyArray<readonly [string, string]>]
> => [
  [
    'Play',
    [
      ['Z–M  S–J', 'play (Shift: accent)'],
      ['K', 'chords / one note at a time'],
      ['[ ]', 'octave down / up'],
      shared('playStop'),
      shared('record'),
      ["'", 'step entry on / off'],
      [`${keysFor('tempoDown')} ${keysFor('tempoUp')}`, 'tempo (Shift: ±5)'],
      shared('tapTempo'),
      [`F  ${keysFor('click')}`, 'swing, click'],
      ['6  ^', 'song: add / take the last off'],
      ['7  &', 'play the song / clear it (twice)'],
    ],
  ],
  [
    'Pattern',
    [
      ['1–4', 'switch pattern'],
      ['Shift+1–4', 'copy this pattern there (twice over notes)'],
      ['← →', 'move (Shift: a beat)'],
      ['↑ ↓', 'pitch (Shift: an octave)'],
      ['.', 'step on / off'],
      [',  ;', 'accent, slide'],
      ['Ctrl+E', 'edit on the piano roll'],
      ['L  Shift+L', 'longer / shorter'],
      [DOUBLE_KEY, 'double it'],
      ['< >', 'turn the pattern a step'],
      ['{ }', 'transpose a semitone'],
      shared('takeBackNote'),
      shared('bringBack'),
      shared('clear'),
    ],
  ],
  [
    'Sound',
    [
      ['Q W', 'cutoff down / up'],
      ['E R', 'resonance'],
      ['T Y', 'envelope amount'],
      ['U I', 'decay'],
      ['O P', 'drive'],
      ['Shift', 'turn knobs further'],
      ['A', 'saw / square / sample'],
      ['Shift+A', 'next starter sound'],
      shared('sampleSets'),
    ],
  ],
  [
    'App',
    [
      shared('exportMidi'),
      shared('silence'),
      shared('help'),
      shared('suspend'),
      shared('quit'),
    ],
  ],
]

/**
The notes under the keys. Exported for tests.
*/
export const HELP_NOTES = [
  'To write a line: ← → to a step, ↑ ↓ for its pitch, then . on or off, , accent and ; slide.',
  'Hold a knob key to sweep it while the pattern plays.',
  'A slide glides into the next note and holds the note under it.',
  'On the piano roll (Ctrl+E): ← → pick a note, Shift or Tab more of them, then ↑ ↓ transpose, , . move, [ ] shorten or lengthen, { } accent, I copy, Delete remove and U undo. Esc goes back.',
]

/**
What a MIDI keyboard does here, under the help's keys.
*/
export const midiNote = (devices: readonly string[]): string =>
  `MIDI: ${devices.join(', ')} plays the bass as the note keys do, with an accent when struck hard. Its first five knobs turn the ones here, from the left, its first fader is the volume, its pitch wheel bends, and its transport buttons play and record. Holding Loop doubles the pattern. Recording keeps a note as long as you hold it.`

/**
The help's own parts for tSoundKit's `useHelp` and `appHelp`: the keys,
the notes and the key colour.
*/
export const HELP = {
  notes: HELP_NOTES,
  keyColor: COLORS.brand,
} as const
