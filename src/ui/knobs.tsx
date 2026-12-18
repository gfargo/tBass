import { cellWidth, truncateCells } from '@gfargo/tsoundkit/text'
import React from 'react'
import { Box, Text } from '@gfargo/tsoundkit/ink'
import {
  KNOB_INFO,
  KNOBS,
  knobText,
  starterFor,
  type Knob,
  type Sound,
} from '../sound.js'
import { keysFor } from './keys.js'
import { COLORS } from './theme.js'

/**
A knob's level as a bar `width` characters wide, in eighths.
*/
export const knobBar = (value: number, width: number): string => {
  const eighths = Math.round(Math.max(0, Math.min(1, value)) * width * 8)
  const full = Math.floor(eighths / 8)
  const part = eighths % 8
  return (
    '█'.repeat(full) +
    (part > 0 ? ' ▏▎▍▌▋▊▉'[part]! : '') +
    '·'.repeat(Math.max(0, width - full - (part > 0 ? 1 : 0)))
  )
}

/**
A set's name cut to `room` cells, wide characters counted as two.
*/
const sampleLabel = (name: string, room: number): string =>
  truncateCells(name, Math.max(4, room))

/**
Where the filter stands now, as a column of the cutoff bar: the envelope
opens it past the knob on each note and lets it fall back.
*/
const filterColumn = (filter: number, width: number): number =>
  Math.min(width - 1, Math.max(0, Math.round(filter * (width - 1))))

export type KnobsProps = {
  readonly sound: Sound
  /**
  Where the filter is now, 0 to 1 on the cutoff knob's scale.
  */
  readonly filter: number
  readonly width: number
  /**
  The sample set loaded for the sample wave, if any.
  */
  readonly sample?: string
}

/**
The five knobs, each with its keys, a bar and its value. The cutoff row
also marks where the filter is right now, so a sweep shows as it plays.
*/
export default function Knobs({ sound, filter, width, sample }: KnobsProps) {
  // Keys, name and value take 26 columns; the bar gets the rest.
  const bar = Math.max(8, Math.min(32, width - 27))
  const sampleText =
    sample === undefined
      ? width < 50
        ? `sample (${keysFor('sampleSets')}: sets)`
        : `sample (${keysFor('sampleSets')} picks a set)`
      : `sample "${sampleLabel(sample, width - 30)}"`
  // The starter sound, after the waves where there's room for it.
  const starter = `Shift+A ${starterFor(sound)?.name ?? 'your own'}`
  const waves = 13 + cellWidth('saw / square / ') + cellWidth(sampleText)
  const showStarter = waves + 3 + cellWidth(starter) <= width
  return (
    <Box flexDirection="column">
      {KNOBS.map((knob) => (
        <KnobRow
          key={knob}
          knob={knob}
          value={sound[knob]}
          bar={bar}
          filter={knob === 'cutoff' ? filter : undefined}
        />
      ))}
      <Text wrap="truncate-end">
        <Text bold color={COLORS.brand}>
          {'A  '}
        </Text>
        <Text>{'Wave'.padEnd(10)}</Text>
        <Text bold={sound.wave === 'saw'} dimColor={sound.wave !== 'saw'}>
          saw
        </Text>
        <Text dimColor> / </Text>
        <Text bold={sound.wave === 'square'} dimColor={sound.wave !== 'square'}>
          square
        </Text>
        <Text dimColor> / </Text>
        <Text bold={sound.wave === 'sample'} dimColor={sound.wave !== 'sample'}>
          {sampleText}
        </Text>
        {showStarter ? <StarterName text={starter} /> : null}
      </Text>
    </Box>
  )
}

/**
The starter sound playing, as `Shift+A Acid`: the key that steps on, then
the name, or "your own" for a sound turned away from every starter.
*/
function StarterName({ text }: { readonly text: string }) {
  const name = text.slice('Shift+A '.length)
  return (
    <>
      <Text>{' '.repeat(3)}</Text>
      <Text bold color={COLORS.brand}>
        Shift+A
      </Text>
      <Text dimColor={name === 'your own'}> {name}</Text>
    </>
  )
}

function KnobRow({
  knob,
  value,
  bar,
  filter,
}: {
  readonly knob: Knob
  readonly value: number
  readonly bar: number
  readonly filter: number | undefined
}) {
  const { label, down, up } = KNOB_INFO[knob]
  const text = knobBar(value, bar)
  const mark = filter === undefined ? -1 : filterColumn(filter, bar)
  return (
    <Text>
      <Text bold color={COLORS.brand}>
        {`${down.toUpperCase()}${up.toUpperCase()} `}
      </Text>
      <Text>{label.padEnd(10)}</Text>
      {mark === -1 ? (
        <Text color={COLORS.knob}>{text}</Text>
      ) : (
        <>
          <Text color={COLORS.knob}>{text.slice(0, mark)}</Text>
          <Text bold color={COLORS.filter}>
            ┃
          </Text>
          <Text color={COLORS.knob}>{text.slice(mark + 1)}</Text>
        </>
      )}
      <Text> {knobText(knob, value).padStart(7)}</Text>
    </Text>
  )
}
