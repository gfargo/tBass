import test from 'ava'
import { line } from '../bank.js'
import {
  clampLength,
  emptyPattern,
  GATE,
  HIGHEST_NOTE,
  isEmpty,
  LOWEST_NOTE,
  MAX_STEPS,
  noteFrequency,
  noteName,
  noteRange,
  playedNotes,
  rotate,
  setStep,
  transpose,
} from '../pattern.js'

test('note names put C at the start of each octave, MIDI style', (t) => {
  t.is(noteName(36), 'C2')
  t.is(noteName(37), 'C#2')
  t.is(noteName(47), 'B2')
  t.is(noteName(24), 'C1')
  t.is(Math.round(noteFrequency(69)), 440)
  t.is(Math.round(noteFrequency(57)), 220)
})

test('a pattern always holds the most steps and keeps its length apart', (t) => {
  const pattern = emptyPattern()
  t.is(pattern.steps.length, MAX_STEPS)
  t.is(pattern.length, 16)
  t.true(isEmpty(pattern))
  t.is(clampLength(0), 1)
  t.is(clampLength(40), MAX_STEPS)
})

test('line reads notes, rests, accents and slides', (t) => {
  const pattern = line('c2! . d#2~ g1!~')
  t.is(pattern.length, 4)
  t.deepEqual(pattern.steps[0], {
    on: true,
    note: 36,
    accent: true,
    slide: false,
  })
  t.false(pattern.steps[1]!.on)
  t.deepEqual(pattern.steps[2], {
    on: true,
    note: 39,
    accent: false,
    slide: true,
  })
  t.deepEqual(pattern.steps[3], {
    on: true,
    note: 31,
    accent: true,
    slide: true,
  })
  t.throws(() => line('h2'))
})

test('transpose moves the whole line and stops at the edges', (t) => {
  const pattern = line('c2 g2 c3')
  t.deepEqual(noteRange(transpose(pattern, 2)), { low: 38, high: 50 })
  const top = transpose(pattern, 100)
  t.is(noteRange(top)!.high, HIGHEST_NOTE)
  // The shape stays: still an octave from bottom to top.
  t.is(noteRange(top)!.high - noteRange(top)!.low, 12)
  t.is(noteRange(transpose(pattern, -100))!.low, LOWEST_NOTE)
})

test('transpose keeps steps past the length on the keys too', (t) => {
  let pattern = setStep(line('c2'), 12, { on: true, note: 60 })
  pattern = { ...pattern, length: 8 }
  pattern = transpose(transpose(pattern, 24), 12)
  t.is(pattern.steps[12]!.note, HIGHEST_NOTE)
  pattern = transpose(transpose(pattern, -36), -36)
  t.true(pattern.steps.every((step) => step.note >= LOWEST_NOTE))
})

test('rotate turns the steps within the length', (t) => {
  const pattern = line('c2 . . e2')
  const turned = rotate(pattern, 1)
  t.is(turned.steps[0]!.note, 40)
  t.true(turned.steps[0]!.on)
  t.true(turned.steps[1]!.on)
  t.is(turned.steps[1]!.note, 36)
  t.deepEqual(rotate(turned, -1).steps.slice(0, 4), pattern.steps.slice(0, 4))
})

test('setStep changes one step', (t) => {
  const pattern = setStep(emptyPattern(), 3, { on: true, note: 40 })
  t.true(pattern.steps[3]!.on)
  t.is(pattern.steps[3]!.note, 40)
  t.false(pattern.steps[2]!.on)
})

test('played notes: a gate of half a step, slides held into the next note', (t) => {
  const notes = playedNotes(line('c2 c2~ g2 . e2~ e2 .'))
  t.deepEqual(
    notes.map(({ start, note, steps }) => [start, note, steps]),
    [
      [0, 36, GATE],
      // Slides into G: held the whole step.
      [1, 36, 1],
      [2, 43, GATE],
      // Slides into the same pitch: one note, two steps and a half.
      [4, 40, 1 + GATE],
    ]
  )
})
