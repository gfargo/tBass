import {
  actionKeyLabel,
  formatBinding,
  actionFor,
  keyMap,
  type ActionKeys,
  type KeyMap,
  type SharedAction,
} from '@gfargo/tsoundkit/keymap'
import type { KeyPress } from '@gfargo/tsoundkit/keys'
import { KNOB_INFO, KNOBS } from '../sound.js'

/**
The keys tBass shares with tPiano, tDrums and tBand, from tSoundKit's key
map. What tBass does differently, on purpose:

- Backspace takes back the last change, typed or recorded, where the other
  apps take back the last note or hit. tBass has no layers, so
  Shift+Backspace and Delete do nothing of their own. Ctrl+Y brings back
  what Backspace took back, change by change, as the other apps bring back
  notes and hits.
- There's no snap to a grid: every note is on a step already, so 8 doubles
  the pattern, and Shift+8 is free.
- Letters play notes, as in tPiano and tBand, so the click, tap and export
  stay on the shared 5, 0 and 9, and 9 writes WAV and MIDI, as in tDrums.
  Not every app has them all: tDrums keeps its click on B (its 5 picks a
  pattern), and tBand saves MIDI from its Song screen (its 9 changes the
  scale).
- \ asks to be pressed again before it clears the pattern, as in tPiano and
  tBand, and Backspace takes a clear back too.
- `/` opens the help as well as `?`, as in tPiano and tDrums. tBand keeps
  `/` for its scenes.
- With the help open, only ? / Esc, Ctrl+Z, Ctrl+C, ↑ ↓ and Page Up and
  Page Down (its pages) do anything, so a key can't change the pattern out
  of sight, as in every app now.
- \, Shift+7 and Shift+1–4 ask to be pressed again, with tSoundKit's
  ConfirmTwice: the question lapses after 3 s or on any other key.
- Note keys only play while stopped, as in the other apps. `'` turns on
  step entry, where they write at the cursor instead. With the sample set
  picker open they still play, as tDrums's pads do, with the set marked
  there once it is read (the sound as it is until then), and write nothing.
- ` opens the sample set picker, as in tPiano and tDrums, and
  Ctrl+E the piano roll, as in every app that has one. While the roll is
  up its keys come first.
- Knobs on Q to P, the wave and starter sounds on A and Shift+A, the slide
  and accent marks and four patterns are tBass's own. The song is on 6 and
  7 (with Shift), where tDrums has J and K.
*/
export const KEYS = keyMap({
  record: { label: 'record (counts in from a stop)' },
  playStop: { label: 'play / stop' },
  takeBackNote: {
    keys: [{ name: 'backspace', shift: false }],
    label: 'take back the last change',
  },
  takeBackLayer: undefined,
  bringBack: { label: 'bring back what was taken back' },
  clear: { label: 'clear the pattern (press twice)' },
  tempoDown: { label: 'tempo down (Shift: 5)' },
  tempoUp: { label: 'tempo up (Shift: 5)' },
  tapTempo: { label: 'tap the tempo' },
  click: { label: 'click on / off' },
  quantize: undefined,
  snapLoop: undefined,
  exportMidi: { label: 'export WAV and MIDI' },
  sampleSets: { label: 'pick a sample set' },
  help: {
    keys: [
      { char: '/', shift: true },
      { char: '/', shift: false },
    ],
    label: 'this help',
  },
  silence: { label: 'silence, or close help' },
  suspend: { label: 'suspend (fg comes back)' },
  quit: { label: 'quit (saves patterns)' },
})

/**
The note keys, a semitone apart from C: the bottom letter row for the
naturals and the row above for the sharps, as on a piano.
*/
export const NOTE_KEYS = 'zsxdcvgbhnjm'

export const noteOffset = (char: string): number | undefined => {
  const index = NOTE_KEYS.indexOf(char)
  return index === -1 || char.length !== 1 ? undefined : index
}

/**
The song's keys: 6 adds this pattern to it (Shift: takes the last one
off), 7 plays it (Shift: clears it). tDrums has its song on J and K, which
tBass plays notes on. Every unshifted symbol key is taken (` opens the
sample sets, ' is step entry), and 6 and 7 are free in the shared key map,
next to the pattern numbers the song chains.
*/
export const SONG_KEYS = { add: '6', play: '7' } as const

/**
The key that turns step entry on and off: beside `;`, after the other
step keys `.` `,` `;`.
*/
export const STEP_ENTRY_KEY = "'"

/**
The key that lets keys held together play as a chord, and how it is written.
*/
export const CHORDS_KEY = 'k'
export const CHORDS_KEY_LABEL = 'K'

/**
The key, with Ctrl, that edits the pattern on the piano roll, as in every app
that has one.
*/
export const EDIT_KEY = 'e'

/**
The key that plays the line twice as one pattern.
*/
export const DOUBLE_KEY = '8'

const chars = (text: string, shift?: boolean) =>
  [...text].map((char) => ({ char, shift }))

/**
The keys only tBass has, for checking that none lands on a shared one.
*/
export const APP_KEYS: Record<string, ActionKeys> = {
  notes: { keys: chars(NOTE_KEYS), label: 'play a note (Shift: accent)' },
  octave: { keys: chars('[]', false), label: 'octave down / up' },
  transpose: { keys: chars('[]', true), label: 'transpose the pattern' },
  patterns: { keys: chars('1234'), label: 'pick or copy a pattern' },
  knobs: {
    keys: KNOBS.flatMap((knob) =>
      chars(`${KNOB_INFO[knob].down}${KNOB_INFO[knob].up}`)
    ),
    label: 'turn a knob',
  },
  wave: { keys: chars('a', false), label: 'saw / square / sample' },
  starters: { keys: chars('a', true), label: 'next starter sound' },
  swing: { keys: chars('f'), label: 'swing' },
  length: { keys: chars('l'), label: 'pattern length' },
  double: { keys: chars(DOUBLE_KEY, false), label: 'double the pattern' },
  step: { keys: chars('.', false), label: 'step on / off' },
  accent: { keys: chars(',', false), label: 'accent' },
  slide: { keys: chars(';'), label: 'slide' },
  stepEntry: { keys: chars(STEP_ENTRY_KEY), label: 'step entry on / off' },
  chords: { keys: chars(CHORDS_KEY, false), label: 'chords on / off' },
  roll: {
    keys: [{ char: EDIT_KEY, ctrl: true }],
    label: 'edit on the piano roll',
  },
  rotate: { keys: chars(',.', true), label: 'turn the pattern' },
  songAdd: {
    keys: chars(SONG_KEYS.add),
    label: 'add to the song (Shift: take the last off)',
  },
  songPlay: {
    keys: chars(SONG_KEYS.play),
    label: 'play the song (Shift: clear it)',
  },
  move: {
    keys: [
      { name: 'up' },
      { name: 'down' },
      { name: 'left' },
      { name: 'right' },
    ],
    label: 'move, pitch',
  },
}

/**
The shared action a key press stands for, if any.
*/
export const sharedAction = (press: KeyPress): SharedAction | undefined =>
  actionFor(KEYS, press)

/**
How the help writes a shared action's keys: `-`, `Enter`.
*/
export const keysFor = (action: keyof KeyMap): string =>
  (KEYS[action]?.keys ?? []).map((binding) => formatBinding(binding)).join(', ')

export const labelFor = (action: keyof KeyMap): string =>
  KEYS[action]?.label ?? ''

/**
The key an action is on now, for a footer or a message: the first of its
keys, as the keys setting has put them.
*/
export const keyLabel = (action: SharedAction): string =>
  actionKeyLabel(KEYS, action, { first: true })
