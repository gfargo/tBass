import { useInput } from 'ink'
import React, { useState } from 'react'
import type { InputMode } from '@gfargo/tsoundkit/key-tracker'
import type { KeyMap } from '@gfargo/tsoundkit/keymap'
import {
  HelpScreen,
  helpPageStep,
  type HelpPageKeys,
  KEY_RELEASE_TEXT,
  layoutHelp,
  type HelpLayout,
} from '@gfargo/tsoundkit/ink'
import { keysFor, labelFor } from './keys.js'
import { COLORS } from './theme.js'

const shared = (action: keyof KeyMap): readonly [string, string] => [
  keysFor(action),
  labelFor(action),
]

/**
Every key, grouped. The keys tBass shares with tPiano, tDrums and tBand
come from the shared key map (keys.ts). The `--help` text lists them too.
*/
export const HELP_SECTIONS: ReadonlyArray<
  readonly [string, ReadonlyArray<readonly [string, string]>]
> = [
  [
    'Play',
    [
      ['Z–M  S–J', 'play (Shift: accent)'],
      ['[ ]', 'octave down / up'],
      shared('playStop'),
      shared('record'),
      ["'", 'step entry on / off'],
      [`${keysFor('tempoDown')} ${keysFor('tempoUp')}`, 'tempo (Shift: ±5)'],
      shared('tapTempo'),
      [`F  ${keysFor('click')}`, 'swing, click'],
      ['6  ^', 'song: add / take the last off'],
      ['`  ~', 'play the song / clear it (twice)'],
    ],
  ],
  [
    'Pattern',
    [
      ['1–4', 'switch pattern'],
      ['Shift+1–4', 'copy this pattern there'],
      ['← →', 'move (Shift: a beat)'],
      ['↑ ↓', 'pitch (Shift: an octave)'],
      ['.', 'step on / off'],
      [',  ;', 'accent, slide'],
      ['L  Shift+L', 'longer / shorter'],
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
      ['K', 'pick a sample set'],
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

export type HelpProps = {
  readonly width: number
  readonly height: number
  /**
  How key releases are being read.
  */
  readonly mode: InputMode
  /**
  How the link to the other apps stands, with `--sync`.
  */
  readonly syncText?: string
}

/**
The notes under the keys. Exported for tests.
*/
export const HELP_NOTES = [
  'To write a line: ← → to a step, ↑ ↓ for its pitch, then . on or off, , accent and ; slide.',
  'Hold a knob key to sweep it while the pattern plays.',
  'A slide glides into the next note and holds the note under it.',
]

const helpNotes = (syncText: string | undefined): string[] =>
  syncText === undefined
    ? HELP_NOTES
    : [...HELP_NOTES, `${syncText}; tempo changes reach every app`]

/**
How the help is laid out in this much room: its columns and pages.
*/
export const helpLayout = ({
  width,
  height,
  mode,
  syncText,
}: HelpProps): HelpLayout =>
  layoutHelp(HELP_SECTIONS, {
    width,
    height,
    notes: [...helpNotes(syncText), KEY_RELEASE_TEXT[mode]],
  })

/**
The keys that turn the help's pages, as its page line names them. The arrows
stay out of it, as in tPiano, tDrums and tBand.
*/
export const HELP_PAGE_KEYS: HelpPageKeys = ['PgUp', 'PgDn']

/**
Every key, in as many columns as fit, on as many pages as the height needs.
Page Up and Page Down turn the pages.
*/
export default function Help(props: HelpProps) {
  const { width, height, mode, syncText } = props
  const pages = helpLayout(props).pages.length
  const [page, setPage] = useState(0)
  useInput(
    (_input, key) => {
      const step = key.pageUp || key.pageDown ? helpPageStep(key) : 0
      if (step !== 0) {
        setPage((previous) =>
          Math.max(0, Math.min(pages - 1, Math.min(previous, pages - 1) + step))
        )
      }
    },
    { isActive: pages > 1 }
  )

  return (
    <HelpScreen
      sections={HELP_SECTIONS}
      width={width}
      height={height}
      keyColor={COLORS.brand}
      keyRelease={mode}
      notes={helpNotes(syncText)}
      page={page}
      pageKeys={HELP_PAGE_KEYS}
    />
  )
}
