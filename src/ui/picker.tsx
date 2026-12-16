import React from 'react'
import { Text } from '@gfargo/tsoundkit/ink'
import { SetPicker } from '@gfargo/tsoundkit/set-picker'
import { SAMPLE_MODES, type SampleMode } from '../sound.js'
import type { PickerState } from './controls.js'
import { COLORS } from './theme.js'

/**
How each way of playing a set sounds, in a few words.
*/
const MODE_TEXT: Record<SampleMode, string> = {
  pitched: 'each note bends a slice to its pitch',
  keys: 'each note plays its own slice, from C2 up',
}

/**
How the marked set will play. Tab changes it.
*/
function ModeLine({ mode }: { readonly mode: SampleMode | undefined }) {
  return (
    <>
      <Text dimColor>Play as </Text>
      {SAMPLE_MODES.map((each) => (
        <Text key={each} inverse={each === mode} bold={each === mode}>
          {` ${each} `}
        </Text>
      ))}
      <Text dimColor>{mode === undefined ? '' : `  ${MODE_TEXT[mode]}`}</Text>
    </>
  )
}

export type PickerProps = {
  readonly picker: PickerState
  /**
  The set loaded now, marked in the list.
  */
  readonly inUse: { readonly name: string } | undefined
  readonly width: number
  readonly height: number
}

/**
The sample sets saved in the slices folder, to play with the sample wave:
tSoundKit's picker, drawn as every app draws it, with how the set will
play.
*/
export default function Picker({ picker, inUse, width, height }: PickerProps) {
  return (
    <SetPicker
      state={picker}
      title="Sample sets"
      inUse={inUse?.name}
      modeLine={<ModeLine mode={picker.mode} />}
      width={width}
      height={height}
      color={COLORS.brand}
    />
  )
}
