import React, { useMemo } from 'react'
import type { InputMode } from '@gfargo/tsoundkit/key-tracker'
import type { KeyMap } from '@gfargo/tsoundkit/keymap'
import {
  HelpScreen,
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
A function, so the keys are the ones the keys setting has put there.
*/
export const helpSections = (): ReadonlyArray<
  readonly [string, ReadonlyArray<readonly [string, string]>]
> => [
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
  /**
  The problems still standing, from the message board, so one that was
  dismissed or scrolled by can be found again.
  */
  readonly problems?: readonly string[]
}

/**
The notes under the keys. Exported for tests.
*/
export const HELP_NOTES = [
  'To write a line: ← → to a step, ↑ ↓ for its pitch, then . on or off, , accent and ; slide.',
  'Hold a knob key to sweep it while the pattern plays.',
  'A slide glides into the next note and holds the note under it.',
]

const helpNotes = (
  syncText: string | undefined,
  problems: readonly string[] = []
): string[] => [
  ...HELP_NOTES,
  ...(syncText === undefined
    ? []
    : [`${syncText}; tempo changes reach every app`]),
  ...problems,
]

/**
How the help is laid out in this much room: its columns and pages.
*/
export const helpLayout = ({
  width,
  height,
  mode,
  syncText,
  problems,
}: HelpProps): HelpLayout =>
  layoutHelp(helpSections(), {
    width,
    height,
    notes: [...helpNotes(syncText, problems), KEY_RELEASE_TEXT[mode]],
  })

/**
Every key, in as many columns as fit, on as many pages as the height needs.
The app turns the pages (↑ ↓ Page Up Page Down, see `helpOwnsKey`), so keys
behind the help never act.
*/
export default function Help(props: HelpProps & { readonly page?: number }) {
  const { width, height, mode, syncText, page = 0, problems } = props
  const sections = useMemo(() => helpSections(), [])
  return (
    <HelpScreen
      sections={sections}
      width={width}
      height={height}
      keyColor={COLORS.brand}
      keyRelease={mode}
      notes={helpNotes(syncText, problems)}
      page={page}
      isActive={false}
    />
  )
}
