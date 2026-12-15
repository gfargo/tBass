import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import { line } from '../bank.js'
import Grid, { Contour, contourLines, rowWidth } from '../ui/grid.js'

const strip = (text = '') =>
  text
    .split(String.fromCodePoint(27))
    .map((part, index) =>
      index === 0 ? part : part.slice(part.indexOf('m') + 1)
    )
    .join('')

const pattern = line('c2 . g2 c3 c2~ e2 . . a1! . . . c2 . . d2')

test('the wide shape strip lines each step up with its cell in the grid', (t) => {
  const grid = strip(
    render(
      <Grid pattern={pattern} cursor={-1} playhead={undefined} perRow={16} />
    ).lastFrame()
  ).split('\n')
  const shape = strip(
    render(
      <Contour wide pattern={pattern} playhead={undefined} height={3} />
    ).lastFrame()
  ).split('\n')
  const notes = grid[1]!
  const bottom = shape.at(-1)!
  for (let index = 0; index < pattern.length; index++) {
    // Each cell starts four columns on, with a space between beats.
    const column = index * 4 + Math.floor(index / 4)
    const step = pattern.steps[index]!
    if (step.on) {
      t.not(notes[column], ' ', `note of step ${index + 1}`)
      t.not(bottom[column], ' ', `block of step ${index + 1}`)
      t.not(bottom[column], '·', `block of step ${index + 1}`)
    } else {
      t.is(notes[column], '·', `rest of step ${index + 1}`)
      t.is(bottom[column], '·', `rest of step ${index + 1}`)
    }
  }

  // No wider than the grid's row of cells.
  t.true(bottom.trimEnd().length <= rowWidth(16))
})

test('a slide joins its note to the next one along the bottom', (t) => {
  const [bottom] = contourLines(line('c2~ d2 e2'), 1, true)
  // C2 is lowest, then its slide, then D2's block, then a gap before E2.
  const block = bottom![4]!
  t.true('▂▃▄▅▆▇█'.includes(block))
  t.is(bottom!.slice(0, 8), `▁▁▁▁${block.repeat(3)} `)
})

test('the narrow strip is a column a step, with a space between beats', (t) => {
  const lines = contourLines(pattern, 3)
  t.is(lines[2]!.length, 16 + 3)
  t.is(lines[2]![1], '·')
  t.is(lines[2]![4], ' ')
})
