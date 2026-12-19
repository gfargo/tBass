/**
 The readme's screenshots, taken by tsoundkit-shots (yarn screenshots).
 Each scene: name (name.svg, or name.gif filmed frame by frame), size
 [columns, rows], args, keys ('a', 'S-a', '+a'/'-a' held with kitty, 250 ms,
 'frame:N'), and wait, start, kitty, files, sound, trim, title. See
 tSoundKit's readme for the whole list.
 */
export const APP = 'tbass'

// Turn a knob for `frames` frames of the GIF, two turns a frame, as a held
// key's repeats would.
const sweep = (key, frames) =>
  Array.from({ length: frames }, () => [key, key, 40, 'frame:160']).flat()

// Let it play for `frames` frames.
const film = (frames) =>
  Array.from({ length: frames }, () => [160, 'frame:160']).flat()

// Every scene starts with no saved patterns, so it plays the starter lines.
export const SCENES = [
  {
    name: 'tbass-sweep.gif',
    size: [80, 21],
    kitty: true,
    args: ['--tempo', '124'],
    keys: [
      'frame:900',
      'Space',
      ...film(6),
      // Open the filter, ring it, then close it again.
      ...sweep('w', 13),
      ...film(4),
      ...sweep('r', 8),
      ...film(4),
      ...sweep('q', 13),
      ...film(6),
      'Space',
      'frame:1200',
    ],
  },
  {
    name: 'tbass-main',
    size: [80, 21],
    kitty: true,
    args: ['--tempo', '124'],
    keys: [
      'Space',
      ...Array.from({ length: 6 }, () => 'Right'),
      // Open the filter a little, and wait for its message to go.
      ...Array.from({ length: 6 }, () => 'w'),
      1700,
    ],
    // So the playing step is a few steps past the cursor.
    wait: 600,
  },
  {
    name: 'tbass-recording',
    size: [80, 22],
    kitty: true,
    args: ['--pattern', '4', '--tempo', '110'],
    keys: [
      // Enter starts the line and records into it.
      'Enter',
      // Notes on steps 1, 4, 7, 9, 11 and 15, give or take a step: one
      // step is 136 ms at 110 BPM.
      'S-z',
      350,
      'z',
      350,
      'v',
      220,
      'S-c',
      220,
      'b',
      480,
      'x',
    ],
    wait: 200,
  },
  {
    name: 'tbass-help',
    size: [100, 30],
    kitty: true,
    args: [],
    // A note first, so the app has seen a key let go.
    keys: ['z', 'S-/'],
    wait: 300,
  },
]
