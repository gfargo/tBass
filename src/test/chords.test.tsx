import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import { delay, plain, rms } from '@gfargo/tsoundkit/testing'
import { createBank, line, parseBank, serializeBank } from '../bank.js'
import { BassEngine } from '../engine/engine.js'
import { patternToMidi } from '../export.js'
import { emptyPattern, stepNotes, type Pattern } from '../pattern.js'
import { notesOf, STEP_TICKS, withNotes } from '../pattern-notes.js'
import App from '../ui/app.js'
import { makeMachine, RATE } from './helpers.js'

const bankWith = (text?: string, chords = true) => {
  const base = createBank()
  return {
    ...base,
    tempo: 120,
    chords,
    patterns: base.patterns.map((_pattern, index) =>
      index === 0 && text !== undefined ? line(text) : emptyPattern()
    ),
  }
}

/**
What a pattern plays, a word a step, as `line` reads it.
*/
const shown = ({ steps, length }: Pattern): string =>
  steps
    .slice(0, length)
    .map((step) =>
      step.on
        ? `${stepNotes(step).join('+')}${step.accent ? '!' : ''}${step.slide ? '~' : ''}`
        : '.'
    )
    .join(' ')

const STEP = 60 / 120 / 4

test('a step holds a chord, lowest first and each note once', (t) => {
  t.is(shown(line('g2+c2+e2+c2! . c2~')), '36+40+43! . 36~')
  t.false('above' in line('c2').steps[0]!)
})

test('a bank keeps its chords, and one without them opens in an older tBass', (t) => {
  const bank = bankWith('c2+e2+g2!~ . c3')
  const text = serializeBank(bank)
  t.is((JSON.parse(text) as { version: number }).version, 2)
  const back = parseBank(text)
  t.deepEqual(back.patterns[0]!.steps, bank.patterns[0]!.steps)
  t.true(back.chords)
  const plainBank = serializeBank(bankWith('c2 . c3', false))
  t.is((JSON.parse(plainBank) as { version: number }).version, 1)
  t.false(parseBank(plainBank).chords)
})

test('a chord on the line plays all its notes, about as loud as one note', (t) => {
  const level = (text: string) => {
    const engine = new BassEngine(RATE, () => line(text))
    engine.start(0)
    const heard = engine.render(500)
    return { notes: engine.line.notes, level: rms(heard) }
  }

  const one = level('c2~ c2~')
  const chord = level('c2+e2+g2~ c2+e2+g2~')
  t.deepEqual(one.notes, [36])
  t.deepEqual(chord.notes, [36, 40, 43])
  t.true(chord.level < one.level * 1.35, `${chord.level} ${one.level}`)
  t.true(chord.level > one.level * 0.6, `${chord.level} ${one.level}`)
})

test('a slide holds the notes two chords share and moves the rest', (t) => {
  const pattern = line('c2+e2+g2~ c2+f2 . .')
  const engine = new BassEngine(RATE, () => pattern)
  engine.start(0)
  engine.render(200)
  t.deepEqual(engine.line.notes, [36, 40, 43])
  engine.render(Math.round(STEP * RATE))
  t.deepEqual(engine.line.notes, [36, 41])
  engine.render(Math.round(STEP * RATE))
  t.deepEqual(engine.line.notes, [])
})

test('keys held together sound together with chords on, and one at a time with them off', (t) => {
  const { machine, engine, advance } = makeMachine(bankWith(undefined, false))
  const hold = () => {
    for (const note of [36, 40, 43]) {
      machine.noteDown(note, false)
    }

    advance(0.05)
    return machine.sounding
  }

  t.deepEqual(hold(), [43])
  t.regex(machine.message ?? '', /K plays chords/v)
  for (const note of [36, 40, 43]) {
    machine.noteUp(note)
  }

  advance(0.5)
  machine.toggleChords()
  t.true(machine.bank.chords)
  t.deepEqual(hold(), [36, 40, 43])
  // Letting one go leaves the others, and glides nowhere.
  machine.noteBack(40)
  machine.noteUp(43)
  advance(0.05)
  t.deepEqual(machine.sounding, [36, 40])
  machine.silence()
  advance(0.05)
  t.deepEqual(engine.keys.notes, [])
  machine.dispose()
})

test('a chord recorded goes on one step, joins what is there and is one undo', (t) => {
  const { machine, advance } = makeMachine(bankWith('c1 . . .'), { countIn: 0 })
  machine.toggleRecord()
  advance(0.01)
  for (const note of [48, 52, 55]) {
    machine.noteDown(note, false)
    advance(0.002)
  }

  advance(0.02)
  for (const note of [48, 52, 55]) {
    machine.noteUp(note)
  }

  t.is(shown(machine.pattern), '24+48+52+55 . . .')
  // The line plays on under the keys.
  machine.takeBack()
  t.is(shown(machine.pattern), '24 . . .')
  machine.bringBack()
  t.is(shown(machine.pattern), '24+48+52+55 . . .')
  machine.dispose()
})

test('a chord held while recording is held in the line', (t) => {
  const { machine, advance } = makeMachine(bankWith('. . . .'), { countIn: 0 })
  machine.toggleRecord()
  advance(0.01)
  machine.noteDown(48, false)
  machine.noteDown(52, false)
  for (let step = 0; step < 10; step++) {
    advance(STEP / 5)
  }

  machine.noteUp(48)
  machine.noteUp(52)
  t.is(shown(machine.pattern), '48+52~ 48+52 . .')
  machine.takeBack()
  t.is(shown(machine.pattern), '. . . .')
  machine.dispose()
})

test('a chord played just before its step is not struck again there', (t) => {
  const { machine, engine, advance } = makeMachine(bankWith('c1 . c1 .'), {
    countIn: 0,
  })
  machine.toggleRecord()
  advance(STEP * 1.9)
  machine.noteDown(48, false)
  machine.noteDown(52, false)
  advance(STEP * 0.3)
  t.is(shown(machine.pattern), '24 . 24+48+52 .')
  t.deepEqual(engine.line.notes, [24])
  t.deepEqual(engine.keys.notes, [48, 52])
  machine.noteUp(48)
  machine.noteUp(52)
  // The next time round the line plays all of it.
  advance(STEP * 4)
  t.deepEqual(engine.line.notes, [24, 48, 52])
  machine.dispose()
})

test('step entry puts keys held together on one step', (t) => {
  const { machine } = makeMachine(bankWith('. . . .'))
  machine.toggleStepEntry()
  machine.noteDown(36, false)
  machine.noteDown(40, false)
  machine.noteDown(43, false)
  t.regex(machine.message ?? '', /^C2 E2 G2 \(C major\) on step 1/v)
  machine.noteUp(36)
  machine.noteUp(40)
  machine.noteUp(43)
  machine.noteDown(38, false)
  t.is(shown(machine.pattern), '36+40+43 38 . .')
  machine.dispose()
})

test('capture keeps chords, and adds them to the line', (t) => {
  const { machine, advance } = makeMachine(bankWith('c1 . . .'))
  machine.play()
  advance(0.01)
  machine.noteDown(48, false)
  machine.noteDown(52, false)
  advance(0.03)
  machine.noteUp(48)
  machine.noteUp(52)
  machine.capture()
  t.is(shown(machine.pattern), '24+48+52 . . .')
  machine.dispose()
})

test('a chord moves as one, and stops at the ends of the range together', (t) => {
  const { machine } = makeMachine(bankWith('c4+e4+g4'))
  machine.nudgePitch(1)
  t.is(shown(machine.pattern), '61+65+68')
  machine.nudgePitch(12)
  t.is(shown(machine.pattern), '65+69+72')
  machine.toggleStep()
  machine.toggleStep()
  t.is(shown(machine.pattern), '65+69+72')
  machine.transpose(-5)
  t.is(shown(machine.pattern), '60+64+67')
  machine.dispose()
})

test('a MIDI file has every note of a chord, tied ones held', (t) => {
  const played = notesOf(line('c2+e2~ c2 . g2'))
  t.deepEqual(
    played.map(({ midi, tick, length }) => [
      midi,
      tick / STEP_TICKS,
      length / STEP_TICKS,
    ]),
    [
      [36, 0, 1.5],
      [40, 0, 1],
      [43, 3, 0.5],
    ]
  )
  t.true(
    patternToMidi(bankWith('c2+e2+g2')).length >
      patternToMidi(bankWith('c2')).length
  )
})

test('a pattern comes back the same from its notes', (t) => {
  for (const pattern of [
    ...createBank().patterns,
    line('c2+e2+g2!~ c2+f2~ c2 . d2!~ . c3'),
  ]) {
    const back = withNotes(pattern, notesOf(pattern))
    t.is(shown(back), shown(pattern))
  }
})

test('the piano roll transposes, moves, copies and accents, each one undo', (t) => {
  const { machine } = makeMachine(bankWith('c2 . d2~ d2 . . . .'))
  const press = (name: string, shift = false) => {
    const key = name.length === 1 ? { char: name } : { name }
    t.true(machine.editKey({ ...key, shift }))
    return shown(machine.pattern)
  }

  machine.editNotes()
  t.regex(machine.message ?? '', /^Note 1 of 2: C2 at bar 1 beat 1/v)
  press('tab')
  t.is(press('up', true), '48 . 50~ 50 . . . .')
  t.is(press('.'), '. 48 . 50~ 50 . . .')
  t.is(press('u'), '48 . 50~ 50 . . . .')
  t.is(press('u'), '36 . 38~ 38 . . . .')
  t.is(press('i'), '36 . 38~ 38 36 . 38~ 38')
  t.regex(machine.message ?? '', /^Copied/v)
  t.is(press('}'), '36 . 38~ 38 36! . 38!~ 38')
  t.is(press('delete'), '36 . 38~ 38 . . . .')
  t.is(press('u'), '36 . 38~ 38 36! . 38!~ 38')
  // From here on one note: its length, by half a step.
  press('left')
  const before = machine.pattern
  press(']')
  press('[')
  t.is(shown(machine.pattern), shown(before))
  t.is(machine.editor.pickedNotes.length, 1)
  machine.editNotes()
  t.false(machine.editor.active)
  machine.dispose()
})

test('the roll picks the same notes after an undo', (t) => {
  const { machine } = makeMachine(bankWith('c2+e2+g2 . a1 .'))
  machine.editNotes()
  machine.editKey({ name: 'tab' })
  for (let count = 0; count < 3; count++) {
    machine.editKey({ name: 'up' })
  }

  for (let count = 0; count < 3; count++) {
    machine.editKey({ char: 'u' })
    t.is(machine.editor.pickedNotes.length, 4)
  }

  t.is(shown(machine.pattern), '36+40+43 . 33 .')
  t.regex(machine.message ?? '', /^Put back 4 notes/v)
  machine.editKey({ char: 'y' })
  t.is(shown(machine.pattern), '37+41+44 . 34 .')
  machine.dispose()
})

test('the screen marks chords, and ~ puts the pattern on the roll', async (t) => {
  const { machine } = makeMachine(bankWith('c2+e2+g2 . c#2 .', false))
  const app = render(<App machine={machine} />)
  await delay(20)
  t.regex(plain(app.lastFrame()), /C2 \+/v)
  t.regex(plain(app.lastFrame()), /step 1: C2 E2 G2 \(C major\)/v)
  app.stdin.write('k')
  await delay(20)
  t.true(machine.chords)
  t.regex(plain(app.lastFrame()).split('\n', 1)[0]!, /chords/v)
  app.stdin.write('\u{5}')
  await delay(20)
  t.log(plain(app.lastFrame()))
  t.regex(plain(app.lastFrame()), /Note 1 of 4: C2/v)
  t.regex(plain(app.lastFrame()), /↑↓ pitch/v)
  app.stdin.write('\t')
  await delay(20)
  app.stdin.write('\u{1B}[A')
  await delay(20)
  t.regex(plain(app.lastFrame()), /All 4 notes: C#2 to G#2/v)
  app.stdin.write('\u{5}')
  await delay(20)
  t.regex(plain(app.lastFrame()), /Cutoff/v)
  app.unmount()
  machine.dispose()
})
