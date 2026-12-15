import React from 'react'
import { Box, Text } from '@gfargo/tsoundkit/ink'
import { setText } from '../samples.js'
import { SAMPLE_MODES } from '../sound.js'
import type { PickerState } from './controls.js'
import { COLORS } from './theme.js'

/**
Lines the picker takes besides its list: its title, how the set will play
and a blank line.
*/
const PICKER_LINES = 3

/**
The sets that fit in `rows` lines, around the one picked. Exported for
tests.
*/
export const pickerWindow = (
  count: number,
  index: number,
  rows: number
): { first: number; count: number } => {
  const shown = Math.max(1, Math.min(count, rows))
  const first = Math.min(
    Math.max(0, index - Math.floor(shown / 2)),
    count - shown
  )
  return { first, count: shown }
}

export type PickerProps = {
  readonly picker: PickerState
  /**
  Where the sets were found.
  */
  readonly folder: string
  /**
  The set loaded now, marked in the list.
  */
  readonly inUse: { readonly name: string } | undefined
  readonly width: number
  readonly height: number
}

/**
The sample sets saved in the slices folder, to play with the sample wave.
*/
export default function Picker({
  picker,
  folder,
  inUse,
  width,
  height,
}: PickerProps) {
  const current = inUse?.name
  const { sets, index, mode } = picker
  const shown = pickerWindow(
    sets.length,
    index,
    Math.max(1, height - PICKER_LINES)
  )
  // Names get up to 24 columns, but leave the description about 26.
  const nameWidth = Math.min(
    24,
    Math.max(10, width - 32),
    Math.max(...sets.map((set) => set.name.length), 4)
  )
  return (
    <Box flexDirection="column" width={width}>
      <Text wrap="truncate-end">
        <Text bold color={COLORS.brand}>
          Sample sets
        </Text>
        <Text dimColor>
          {'  '}
          {index + 1}/{sets.length}
          {'  '}
          {folder}
        </Text>
      </Text>
      <Text wrap="truncate-end">
        <Text dimColor>Play as </Text>
        {SAMPLE_MODES.map((each) => (
          <Text key={each} inverse={each === mode} bold={each === mode}>
            {` ${each} `}
          </Text>
        ))}
        <Text dimColor>
          {mode === 'pitched'
            ? '  each note bends a slice to its pitch'
            : '  each note plays its own slice, from C2 up'}
        </Text>
      </Text>
      <Text> </Text>
      {sets.slice(shown.first, shown.first + shown.count).map((set, at) => {
        const picked = shown.first + at === index
        const name =
          set.name.length > nameWidth
            ? `${set.name.slice(0, nameWidth - 1)}…`
            : set.name.padEnd(nameWidth)
        return (
          <Text key={set.name} wrap="truncate-end">
            <Text bold color={COLORS.brand}>
              {picked ? '› ' : '  '}
            </Text>
            <Text inverse={picked} bold={set.name === current}>
              {name}
            </Text>
            <Text dimColor={!picked}>
              {'  '}
              {setText(set)}
              {set.name === current ? '  (in use)' : ''}
            </Text>
          </Text>
        )
      })}
    </Box>
  )
}
