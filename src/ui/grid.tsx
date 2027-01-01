import React, { memo } from 'react'
import { Box, Text } from '@gfargo/tsoundkit/ink'
import { noColor } from '@gfargo/tsoundkit/terminal'
import {
  isEmpty,
  noteName,
  noteRange,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  type Pattern,
  type Step,
} from '../pattern.js'
import { COLORS } from './theme.js'

/**
How wide one step is drawn: a note name like `C#2` and a mark.
*/
export const CELL_WIDTH = 4

/**
Lines each row of steps takes: numbers, notes and marks.
*/
export const LINES_PER_ROW = 3

/**
Columns between the grid and what it says about steps out of sight.
*/
const MARKER_GAP = 2

/**
How wide a row of `steps` steps is, with a space between beats.
*/
export const rowWidth = (steps: number): number =>
  steps * CELL_WIDTH + Math.max(0, Math.ceil(steps / STEPS_PER_BEAT) - 1)

/**
The marks under a step: `!` for an accent and `~` for a slide into the
next step.
*/
const marks = (step: Step): string =>
  step.on ? `${step.accent ? '!' : ' '}${step.slide ? '~' : ' '}` : '  '

/**
What a step's cell says: the note name, or a dot for a rest.
*/
export const cellText = (step: Step): string =>
  (step.on ? noteName(step.note) : '·').padEnd(CELL_WIDTH - 1)

/**
What follows a step's note: `+` when it is the lowest of a chord.
*/
export const chordMark = (step: Step): string =>
  step.on && step.above !== undefined ? '+' : ' '

export type GridProps = {
  readonly pattern: Pattern
  /**
  What to say under the first row when every step is a rest.
  */
  readonly emptyText?: string
  readonly cursor: number
  /**
  The step being heard, while the pattern on screen plays.
  */
  readonly playhead: number | undefined
  /**
  How many steps fit on a row: 16, or 8 in a narrow window.
  */
  readonly perRow: number
  /**
  The steps shown, when not all fit: from `first`, `count` of them.
  */
  readonly first?: number
  readonly count?: number
  /**
  The room the grid has, for saying which steps are out of sight.
  */
  readonly width?: number
}

/**
What to say beside the grid about steps out of sight, from `from` to `to`
(counted from 1), in `room` columns: `steps 25–32 ↓`, or `25–32 ↓` when
that's all that fits. Exported for tests.
*/
export const hiddenText = (
  from: number,
  to: number,
  arrow: '↑' | '↓',
  room = Infinity
): string => {
  const span = from === to ? String(from) : `${from}–${to}`
  const long = `${from === to ? 'step' : 'steps'} ${span} ${arrow}`
  return long.length <= room ? long : `${span} ${arrow}`
}

/**
The pattern as rows of steps. Each step shows its note, with `!` under it
for an accent and `~` for a slide; the cursor is drawn inverted and the
step being heard in green. Drawn again only when one of its props changes,
not each time the filter marker moves.
*/
function Grid({
  pattern,
  emptyText,
  cursor,
  playhead,
  perRow,
  first = 0,
  count = pattern.length,
  width,
}: GridProps) {
  const empty = emptyText !== undefined && isEmpty(pattern)
  const rows: number[][] = []
  const end = Math.min(pattern.length, first + count)
  for (let start = first; start < end; start += perRow) {
    rows.push(
      Array.from(
        { length: Math.min(perRow, end - start) },
        (_, index) => start + index
      )
    )
  }

  // Steps out of sight: those before the first row on its number line,
  // those after the last row on its marks line.
  const room =
    width === undefined ? undefined : width - rowWidth(perRow) - MARKER_GAP
  const above =
    first > 0 ? hiddenText(1, first, '↑', room ?? Infinity) : undefined
  const below =
    end < pattern.length
      ? hiddenText(end + 1, pattern.length, '↓', room ?? Infinity)
      : undefined
  // Both markers start in the same column, past the widest row.
  const pad = (used: number) =>
    ' '.repeat(Math.max(1, rowWidth(perRow) + MARKER_GAP - used))
  return (
    <Box flexDirection="column">
      {rows.map((row, rowIndex) => (
        <Box key={row[0]} flexDirection="column">
          <Text>
            {row.map((index) => (
              <StepNumber key={index} index={index} />
            ))}
            {above !== undefined && rowIndex === 0 ? (
              <Text dimColor>
                {pad(
                  row.length * CELL_WIDTH +
                    row.filter((index) => (index + 1) % STEPS_PER_BEAT === 0)
                      .length
                )}
                {above}
              </Text>
            ) : null}
          </Text>
          <Text>
            {row.map((index) => (
              <Cell
                key={index}
                index={index}
                step={pattern.steps[index]!}
                isCursor={index === cursor}
                isPlaying={index === playhead}
              />
            ))}
          </Text>
          {empty && rowIndex === 0 ? (
            <Text dimColor wrap="truncate-end">
              {emptyText}
            </Text>
          ) : (
            <Text>
              {row.map((index) => {
                const step = pattern.steps[index]!
                return (
                  <Text key={index}>
                    <Text bold color={COLORS.accent}>
                      {` ${marks(step)[0]!}`}
                    </Text>
                    <Text bold color={COLORS.slide}>
                      {marks(step)[1]!}
                    </Text>
                    <Text> </Text>
                    {gap(index, row)}
                  </Text>
                )
              })}
              {below !== undefined && rowIndex === rows.length - 1 ? (
                <Text dimColor>
                  {pad(
                    row.length * CELL_WIDTH +
                      row.filter((index) => gap(index, row) !== '').length
                  )}
                  {below}
                </Text>
              ) : null}
            </Text>
          )}
        </Box>
      ))}
    </Box>
  )
}

export default memo(Grid)

const gap = (index: number, row: readonly number[]): string =>
  (index + 1) % STEPS_PER_BEAT === 0 && index !== row.at(-1) ? ' ' : ''

function StepNumber({ index }: { readonly index: number }) {
  const onBeat = index % STEPS_PER_BEAT === 0
  const onBar = index % STEPS_PER_BAR === 0
  return (
    <Text dimColor={!onBar} bold={onBar}>
      {(onBeat ? String(index + 1) : '').padEnd(CELL_WIDTH)}
      {(index + 1) % STEPS_PER_BEAT === 0 ? ' ' : ''}
    </Text>
  )
}

function Cell({
  index,
  step,
  isCursor,
  isPlaying,
}: {
  readonly index: number
  readonly step: Step
  readonly isCursor: boolean
  readonly isPlaying: boolean
}) {
  let color: string | undefined
  if (isPlaying) {
    color = 'black'
  } else if (step.on) {
    color = step.accent ? COLORS.accent : COLORS.note
  }

  return (
    <Text>
      <Text
        inverse={noColor ? isPlaying : isCursor && !isPlaying}
        underline={noColor && isCursor}
        bold={step.on || isPlaying}
        dimColor={!step.on && !isPlaying && !isCursor}
        color={color}
        backgroundColor={isPlaying ? COLORS.playheadPaper : undefined}
      >
        {cellText(step)}
      </Text>
      <Text color={COLORS.slide}>{chordMark(step)}</Text>
      {(index + 1) % STEPS_PER_BEAT === 0 ? ' ' : ''}
    </Text>
  )
}

/**
The line's shape: the higher the note the higher the block, so a
pattern's rise and fall reads at a glance. With `wide`, each step is as
wide as its cell in the grid above and lines up with it, and a slide joins
its note to the next one; otherwise each step is one column, with a space
between beats.
*/
function LineContour({
  pattern,
  playhead,
  height = 4,
  wide = false,
}: {
  readonly pattern: Pattern
  readonly playhead: number | undefined
  readonly height?: number
  readonly wide?: boolean
}) {
  const cells = contourCells(pattern, height, wide)
  return (
    <Box flexDirection="column">
      {Array.from({ length: height }, (_, row) => (
        <Text key={row}>
          {cells.map((cell, index) => (
            <Text key={index}>
              <Text
                color={
                  index === playhead
                    ? COLORS.playhead
                    : pattern.steps[index]?.accent
                      ? COLORS.accent
                      : COLORS.knob
                }
              >
                {cell.lines[row]}
                {cell.after[row]}
              </Text>
            </Text>
          ))}
        </Text>
      ))}
    </Box>
  )
}

export const Contour = memo(LineContour)

const BLOCKS = ' ▁▂▃▄▅▆▇█'

/**
One step of the contour: its block in each line, top first, and what
follows it before the next step (the space after a cell and between
beats, filled where a slide joins the next note).
*/
type ContourCell = {
  readonly lines: string[]
  readonly after: string[]
}

/**
Each step's part of the contour, `height` lines high, one column a step
or, with `wide`, as wide as the grid's cells.
*/
export const contourCells = (
  pattern: Pattern,
  height: number,
  wide = false,
  range = noteRange(pattern)
): ContourCell[] => {
  const width = wide ? CELL_WIDTH - 1 : 1
  const cells: ContourCell[] = []
  for (let index = 0; index < pattern.length; index++) {
    const step = pattern.steps[index]!
    const space =
      (wide ? 1 : 0) +
      ((index + 1) % STEPS_PER_BEAT === 0 && index < pattern.length - 1 ? 1 : 0)
    const lines: string[] = []
    const after: string[] = []
    if (range === undefined || !step.on) {
      for (let row = 0; row < height; row++) {
        lines.push((row === height - 1 && !step.on ? '·' : ' ').padEnd(width))
        after.push(' '.repeat(space))
      }

      cells.push({ lines, after })
      continue
    }

    const span = Math.max(1, range.high - range.low)
    // Eighths of a line from the bottom, at least one so the lowest shows.
    const level = Math.max(
      1,
      Math.round(((step.note - range.low) / span) * (height * 8 - 1)) + 1
    )
    const next = pattern.steps[(index + 1) % pattern.length]!
    const joins = wide && step.slide && next.on
    for (let row = 0; row < height; row++) {
      const fromBottom = height - 1 - row
      const fill = Math.min(8, Math.max(0, level - fromBottom * 8))
      lines.push(BLOCKS[fill]!.repeat(width))
      // A slide joins the next note along the bottom.
      after.push(
        joins && row === height - 1 ? '▁'.repeat(space) : ' '.repeat(space)
      )
    }

    cells.push({ lines, after })
  }

  return cells
}

/**
The contour as lines of text, top first: exported for tests.
*/
export const contourLines = (
  pattern: Pattern,
  height: number,
  wide = false
): string[] =>
  Array.from({ length: height }, (_, row) =>
    contourCells(pattern, height, wide)
      .map((cell) => `${cell.lines[row]!}${cell.after[row]!}`)
      .join('')
  )
