import test from 'ava'
import { rms } from '@gfargo/tsoundkit/testing'
import { createBank, line } from '../bank.js'
import { emptyPattern, MAX_STEPS } from '../pattern.js'
import {
  clampKnob,
  DEFAULT_SOUND,
  KNOBS,
  STARTER_SOUNDS,
  starterFor,
} from '../sound.js'
import { makeMachine, RATE } from './helpers.js'

const bankWith = (...lines: string[]) => {
  const base = createBank()
  return {
    ...base,
    tempo: 120,
    patterns: base.patterns.map((_pattern, index) =>
      lines[index] === undefined ? emptyPattern() : line(lines[index])
    ),
  }
}

test('stopped, a note key only plays, as in the other apps', (t) => {
  const { machine, changes } = makeMachine(bankWith())
  machine.noteDown(40, true)
  machine.noteUp(40)
  t.true(machine.pattern.steps.every((step) => !step.on))
  t.is(machine.getState().cursor, 0)
  t.is(changes.length, 0)
  t.false(machine.getState().stepEntry)
})

test('keys play over the line, and take its place only while recording', (t) => {
  const { machine } = makeMachine(bankWith('c2 c2 c2 c2'))
  const { engine } = machine
  machine.play()
  engine.render(100)
  machine.noteDown(48, false)
  engine.render(4000)
  t.true(engine.solo.sounding)
  t.true(engine.voice.sounding)
  machine.noteUp(48)
  engine.render(4000)
  t.false(engine.solo.sounding)
  t.true(machine.playing)
  machine.dispose()
})

test('step entry writes at the cursor, moves on and says so', (t) => {
  const { machine, changes } = makeMachine(bankWith())
  machine.toggleStepEntry()
  t.true(machine.getState().stepEntry)
  t.regex(machine.getState().message ?? '', /notes go in at the cursor/v)
  machine.noteDown(40, true)
  t.is(machine.getState().message, 'E2 accent on step 1, Backspace takes back')
  machine.noteUp(40)
  machine.noteDown(43, false)
  const { steps } = machine.pattern
  t.deepEqual(steps[0], { on: true, note: 40, accent: true, slide: false })
  t.is(steps[1]!.note, 43)
  t.is(machine.getState().cursor, 2)
  t.true(changes.length >= 2)
})

test('step, accent and slide toggle at the cursor', (t) => {
  const { machine } = makeMachine(bankWith())
  machine.setCursor(5)
  machine.toggleStep()
  t.true(machine.pattern.steps[5]!.on)
  machine.toggleAccent()
  machine.toggleSlide()
  t.true(machine.pattern.steps[5]!.accent)
  t.true(machine.pattern.steps[5]!.slide)
  machine.nudgePitch(12)
  t.is(machine.pattern.steps[5]!.note, machine.keyNote(0) + 12)
  machine.toggleStep()
  t.false(machine.pattern.steps[5]!.on)
})

test('step entry keeps a slide and ends when the line plays', (t) => {
  const { machine } = makeMachine(bankWith())
  machine.toggleSlide()
  machine.toggleStepEntry()
  machine.noteDown(38, false)
  t.deepEqual(machine.pattern.steps[0], {
    on: true,
    note: 38,
    accent: false,
    slide: true,
  })
  t.is(machine.getState().message, 'D2 on step 1, Backspace takes back')
  machine.play()
  t.false(machine.getState().stepEntry)
  machine.toggleStepEntry()
  t.false(machine.getState().stepEntry)
  t.regex(machine.getState().message ?? '', /works while stopped/v)
  machine.stop()
  machine.noteDown(40, false)
  t.false(machine.pattern.steps[1]!.on)
  machine.toggleStepEntry()
  machine.toggleStepEntry()
  t.is(machine.getState().message, 'Step entry off: notes only play')
})

test('backspace takes back changes, newest first', (t) => {
  const { machine } = makeMachine(bankWith())
  machine.toggleStepEntry()
  machine.noteDown(36, false)
  machine.noteDown(38, false)
  machine.takeBack()
  t.false(machine.pattern.steps[1]!.on)
  t.true(machine.pattern.steps[0]!.on)
  machine.takeBack()
  t.false(machine.pattern.steps[0]!.on)
  machine.takeBack()
  t.is(machine.getState().message, 'Nothing to take back')
})

test('Ctrl+Y brings back what Backspace took back, last first', (t) => {
  const { machine } = makeMachine(bankWith())
  machine.toggleStepEntry()
  machine.noteDown(36, false)
  machine.noteDown(38, true)
  const written = machine.pattern
  machine.takeBack()
  machine.takeBack()
  t.false(machine.pattern.steps[0]!.on)
  machine.bringBack()
  t.is(machine.getState().message, 'Brought back step 1')
  t.deepEqual(machine.pattern.steps[0], {
    on: true,
    note: 36,
    accent: false,
    slide: false,
  })
  t.false(machine.pattern.steps[1]!.on)
  t.is(machine.getState().cursor, 0)
  machine.bringBack()
  t.is(machine.getState().message, 'Brought back step 2')
  t.deepEqual(machine.pattern, written)
  machine.bringBack()
  t.is(machine.getState().message, 'Nothing to bring back')
  // What came back can be taken back again.
  machine.takeBack()
  t.is(machine.getState().message, 'Took back step 2')
  t.false(machine.pattern.steps[1]!.on)
})

test('with nothing taken back, Ctrl+Y says so and changes nothing', (t) => {
  const { machine, changes } = makeMachine(bankWith('c2 d2'))
  const start = machine.pattern
  machine.bringBack()
  t.is(machine.getState().message, 'Nothing to bring back')
  t.is(machine.pattern, start)
  t.is(changes.length, 0)
})

test('a new change ends what Ctrl+Y can bring back', (t) => {
  const { machine } = makeMachine(bankWith())
  machine.toggleStepEntry()
  machine.noteDown(36, false)
  machine.noteDown(38, false)
  machine.takeBack()
  machine.setCursor(5)
  machine.toggleStep()
  machine.bringBack()
  t.is(machine.getState().message, 'Nothing to bring back')
  t.false(machine.pattern.steps[1]!.on)
  t.true(machine.pattern.steps[5]!.on)
})

test('a recorded note ends what Ctrl+Y can bring back', (t) => {
  const { machine, advance } = makeMachine(bankWith(), { countIn: 0 })
  machine.toggleStep()
  machine.takeBack()
  t.false(machine.pattern.steps[0]!.on)
  machine.toggleRecord()
  advance(0.27)
  machine.noteDown(41, false)
  machine.noteUp(41)
  machine.stop()
  t.is(machine.pattern.steps[2]!.note, 41)
  machine.bringBack()
  t.is(machine.getState().message, 'Nothing to bring back')
  t.false(machine.pattern.steps[0]!.on)
})

test('recording puts a note on the step being heard', (t) => {
  const { machine, advance } = makeMachine(bankWith(), { countIn: 0 })
  machine.toggleRecord()
  t.true(machine.playing)
  // 120 BPM: a step is 0.125 s. A little after step 3 starts.
  advance(0.27)
  machine.noteDown(41, false)
  machine.noteUp(41)
  // Just before step 6: it goes on step 6, not 5.
  advance(0.33)
  machine.noteDown(43, true)
  t.true(machine.pattern.steps[2]!.on)
  t.is(machine.pattern.steps[2]!.note, 41)
  t.true(machine.pattern.steps[5]!.on)
  t.true(machine.pattern.steps[5]!.accent)
  t.is(machine.pattern.steps.filter((step) => step.on).length, 2)
})

test('a note recorded just before its step is heard once', (t) => {
  const { machine, engine, advance } = makeMachine(
    { ...bankWith(), tempo: 60 },
    { countIn: 0 }
  )
  const played: number[] = []
  const noteOn = engine.voice.noteOn.bind(engine.voice)
  engine.voice.noteOn = (note, accent) => {
    played.push(note)
    noteOn(note, accent)
  }

  machine.toggleRecord()
  // 60 BPM: a step is 0.25 s, so step 5 starts at 1 s. A short tap just
  // before it goes on step 5 and isn't played again when step 5 comes.
  advance(0.95)
  machine.noteDown(40, false)
  advance(0.02)
  machine.noteUp(40)
  advance(0.5)
  t.true(machine.pattern.steps[4]!.on)
  t.deepEqual(played, [40])
  // The next time round, the step plays it.
  advance(4)
  t.deepEqual(played, [40, 40])
})

test('recording from a stop counts in a bar first', (t) => {
  const { machine, advance } = makeMachine(bankWith('c2 c2 c2 c2'))
  machine.toggleRecord()
  t.true(machine.playing)
  t.is(machine.getState().message, 'Recording after a bar of clicks')
  // 120 BPM: a beat is 0.5 s, so the bar of clicks lasts 2 s.
  t.is(machine.getState().countingIn, 4)
  advance(0.6)
  t.is(machine.getState().countingIn, 3)
  t.is(machine.getState().step, undefined)
  // A note during the count-in is heard, not written.
  machine.noteDown(41, false)
  machine.noteUp(41)
  advance(1)
  t.is(machine.getState().countingIn, 1)
  t.is(machine.pattern.steps.filter((step) => step.on).length, 4)
  advance(0.5)
  t.is(machine.getState().countingIn, undefined)
  t.is(machine.getState().step, 0)
  advance(0.2)
  machine.noteDown(43, false)
  t.is(machine.pattern.steps[2]!.note, 43)
})

test('a note just before the count-in ends lands on the first step', (t) => {
  const { machine, advance } = makeMachine(bankWith())
  machine.toggleRecord()
  advance(1.97)
  machine.noteDown(40, true)
  t.deepEqual(machine.pattern.steps[0], {
    on: true,
    note: 40,
    accent: true,
    slide: false,
  })
})

test('Enter during the count-in calls it off', (t) => {
  const { machine, advance } = makeMachine(bankWith())
  machine.toggleRecord()
  advance(0.5)
  machine.toggleRecord()
  t.false(machine.playing)
  t.false(machine.getState().recording)
  t.is(machine.getState().message, 'Count-in called off')
})

test('two bars of count-in, none, and none when already playing', (t) => {
  const two = makeMachine(bankWith(), { countIn: 2 })
  two.machine.toggleRecord()
  t.is(two.machine.getState().countingIn, 8)
  t.regex(two.machine.getState().message ?? '', /after 2 bars of clicks/v)
  const none = makeMachine(bankWith(), { countIn: 0 })
  none.machine.toggleRecord()
  t.is(none.machine.getState().countingIn, undefined)
  t.is(none.machine.getState().step, undefined)
  none.advance(0.01)
  t.is(none.machine.getState().step, 0)
  const playing = makeMachine(bankWith())
  playing.machine.play()
  playing.advance(0.3)
  playing.machine.toggleRecord()
  t.is(playing.machine.getState().countingIn, undefined)
  t.true(playing.machine.getState().recording)
})

test('playing without recording, notes are only heard', (t) => {
  const { machine, advance } = makeMachine(bankWith())
  machine.play()
  advance(0.2)
  machine.noteDown(41, false)
  t.true(machine.pattern.steps.every((step) => !step.on))
})

test('a key let go just before stop still ends its note', (t) => {
  const { machine, output, advance } = makeMachine(bankWith())
  machine.play()
  advance(0.2)
  machine.noteDown(40, false)
  advance(0.2)
  // The release waits for the output lead; stop comes before it is heard.
  machine.noteUp(40)
  machine.stop()
  output.heard = []
  advance(3)
  t.false(machine.engine.voice.sounding)
  t.true(rms(output.heard, output.heard.length - 800) < 0.001)
})

test('a pattern picked while playing waits for the end of this one', (t) => {
  const { machine, advance } = makeMachine(bankWith('c2 c2 c2 c2', 'g1 g1'))
  machine.play()
  advance(0.1)
  machine.selectPattern(1)
  t.is(machine.getState().queued, 1)
  t.is(machine.bank.current, 0)
  advance(0.5)
  t.is(machine.bank.current, 1)
  t.is(machine.getState().queued, undefined)
})

test('stopped, a pattern switch is at once; Shift copies', (t) => {
  const { machine } = makeMachine(bankWith('c2 d2'))
  machine.selectPattern(2)
  t.is(machine.bank.current, 2)
  machine.selectPattern(0)
  machine.copyPatternTo(3)
  // The copy stays on the pattern copied, as in tDrums.
  t.is(machine.bank.current, 0)
  t.deepEqual(machine.bank.patterns[3], machine.bank.patterns[0])
  machine.copyPatternTo(0)
  t.is(
    machine.getState().message,
    'This is pattern 1: Shift and another number copies it there'
  )
})

test('holding track right copies into the next empty pattern and goes there', (t) => {
  const { machine } = makeMachine(bankWith('c2 d2', 'g1'))
  machine.copyToNext()
  // The second has notes, so it is left alone.
  t.is(machine.bank.current, 2)
  t.deepEqual(machine.bank.patterns[2], machine.bank.patterns[0])
  t.is(
    machine.getState().message,
    "Copied pattern 1 to 3, and you're on the copy"
  )
  machine.copyToNext()
  t.is(machine.bank.current, 3)
  machine.copyToNext()
  t.is(machine.bank.current, 3)
  t.regex(machine.getState().message ?? '', /All 4 patterns have notes/v)
  // While the line plays the copy waits for its end, as picking one does.
  const other = makeMachine(bankWith('c2 d2')).machine
  other.play()
  other.copyToNext()
  t.is(other.bank.current, 0)
  t.deepEqual(other.bank.patterns[1], other.bank.patterns[0])
  other.stop()
})

test('a copy keeps song mode and what plays', (t) => {
  const { machine } = makeMachine({
    ...bankWith('c2 d2', 'e2'),
    song: [0, 1],
  })
  machine.toggleSong()
  machine.play()
  machine.copyPatternTo(2)
  t.true(machine.songMode)
  t.is(machine.bank.current, 0)
  machine.stop()
})

test('an empty pattern says so instead of turning or transposing', (t) => {
  const { machine } = makeMachine(bankWith())
  machine.transpose(-1)
  t.is(machine.getState().message, 'Pattern 1 is empty')
  machine.rotate(1)
  t.is(machine.getState().message, 'Pattern 1 is empty')
  // Nothing went on the history.
  machine.takeBack()
  t.is(machine.getState().message, 'Nothing to take back')
})

test('length, transpose and turning the pattern', (t) => {
  const { machine } = makeMachine(bankWith('c2 d2 e2 f2'))
  machine.changeLength(2)
  t.is(machine.pattern.length, 6)
  machine.transpose(12)
  t.is(machine.pattern.steps[0]!.note, 48)
  machine.rotate(1)
  t.is(machine.pattern.steps[1]!.note, 48)
  machine.clearPattern()
  t.true(machine.pattern.steps.every((step) => !step.on))
})

test('8 doubles the line, with the cursor on the copy', (t) => {
  const { machine } = makeMachine(bankWith('c2 d2! . f2~'))
  const start = machine.pattern
  machine.doublePattern()
  t.is(machine.pattern.length, 8)
  t.is(machine.pattern.steps.length, MAX_STEPS)
  t.deepEqual(machine.pattern.steps.slice(4, 8), start.steps.slice(0, 4))
  t.is(machine.getState().cursor, 4)
  t.is(machine.getState().message, 'Steps 5–8 are a copy, Backspace takes back')
  // A change to the copy leaves the first time round alone.
  machine.toggleStep()
  t.true(machine.pattern.steps[0]!.on)
  t.false(machine.pattern.steps[4]!.on)
  machine.takeBack()
  machine.takeBack()
  t.is(machine.getState().message, 'Took back the doubling')
  t.deepEqual(machine.pattern, start)
  for (const length of [8, 16, 32, 64]) {
    machine.doublePattern()
    t.is(machine.pattern.length, length)
  }

  machine.doublePattern()
  t.is(machine.pattern.length, 64)
  t.is(machine.getState().message, 'A pattern holds 64 steps at most')
  machine.selectPattern(3)
  machine.clearPattern()
  machine.doublePattern()
  t.is(machine.getState().message, 'Pattern 4 is empty')
})

test('Backspace takes back whole-pattern changes in order', (t) => {
  const { machine } = makeMachine(bankWith('c2 d2 e2 f2'))
  const start = machine.pattern
  machine.toggleAccent()
  machine.transpose(2)
  machine.changeLength(2)
  machine.setCursor(3)
  machine.rotate(1)
  t.is(machine.getState().cursor, 4)
  machine.clearPattern()
  t.is(
    machine.getState().message,
    'Cleared pattern 1 · Backspace brings it back'
  )
  machine.takeBack()
  t.is(
    machine.getState().message,
    'Brought back pattern 1 · Ctrl+Y clears it again'
  )
  machine.takeBack()
  t.is(machine.getState().message, 'Took back turning the pattern')
  t.is(machine.getState().cursor, 3)
  t.is(machine.pattern.steps[0]!.note, 38)
  machine.takeBack()
  t.is(machine.pattern.length, 4)
  machine.takeBack()
  t.is(machine.getState().message, 'Took back the transpose')
  // The step from before the transpose comes back on its own.
  t.is(machine.pattern.steps[0]!.note, 36)
  t.true(machine.pattern.steps[0]!.accent)
  machine.takeBack()
  t.deepEqual(machine.pattern, start)
  machine.takeBack()
  t.is(machine.getState().message, 'Nothing to take back')
})

test('Ctrl+Y brings back whole-pattern changes in order', (t) => {
  const { machine } = makeMachine(bankWith('c2 d2 e2 f2'))
  machine.transpose(2)
  machine.setCursor(3)
  machine.rotate(1)
  const turned = machine.pattern
  const { cursor } = machine.getState()
  machine.clearPattern()
  const cleared = machine.pattern
  machine.takeBack()
  machine.takeBack()
  machine.takeBack()
  t.is(machine.pattern.steps[0]!.note, 36)
  machine.bringBack()
  t.is(machine.getState().message, 'Brought back the transpose')
  t.is(machine.pattern.steps[0]!.note, 38)
  machine.bringBack()
  t.is(machine.getState().message, 'Brought back turning the pattern')
  t.deepEqual(machine.pattern, turned)
  t.is(machine.getState().cursor, cursor)
  machine.bringBack()
  t.is(
    machine.getState().message,
    'Cleared pattern 1 · Backspace brings it back'
  )
  t.deepEqual(machine.pattern, cleared)
  machine.takeBack()
  t.deepEqual(machine.pattern, turned)
})

test('a copy over another pattern can be taken back', (t) => {
  const { machine } = makeMachine(bankWith('c2 d2', 'g1'))
  const second = machine.bank.patterns[1]
  machine.copyPatternTo(1)
  t.is(machine.bank.current, 0)
  t.deepEqual(machine.bank.patterns[1], machine.pattern)
  machine.takeBack()
  t.is(machine.bank.patterns[1], second)
  // Stopped, taking back goes to the pattern it changed, so it shows.
  t.is(machine.bank.current, 1)
  t.is(machine.getState().message, 'Took back the copy over pattern 2')
})

test('taking back a step on a pattern not shown names it, and goes there when stopped', (t) => {
  const { machine } = makeMachine(bankWith('c2 d2', 'g1'))
  machine.toggleStep()
  machine.selectPattern(1)
  machine.takeBack()
  t.is(machine.bank.current, 0)
  t.is(machine.getState().message, 'Took back step 1 in pattern 1')
  machine.selectPattern(1)
  machine.play()
  machine.bringBack()
  // Playing, it stays where it is and says where the change was.
  t.is(machine.bank.current, 1)
  t.is(machine.getState().message, 'Brought back step 1 in pattern 1')
  machine.stop()
})

test('with --undo 0 nothing says Backspace takes back', (t) => {
  const { machine } = makeMachine(bankWith('c2'), { undo: 0 })
  machine.clearPattern()
  t.is(machine.getState().message, 'Cleared pattern 1')
  machine.takeBack()
  t.is(machine.getState().message, 'Nothing to take back')
  machine.bringBack()
  t.is(machine.getState().message, 'Nothing to bring back')
})

test('knobs turn within range and reach the voice', (t) => {
  const { machine, engine } = makeMachine(bankWith())
  machine.turnKnob('cutoff', 5)
  t.is(machine.bank.sound.cutoff, 1)
  t.is(engine.voice.sound.cutoff, 1)
  machine.turnKnob('cutoff', -0.25)
  t.is(machine.bank.sound.cutoff, 0.75)
  t.regex(machine.getState().message ?? '', /Cutoff/v)
  machine.toggleWave()
  t.is(engine.voice.sound.wave, 'square')
})

test('tempo and swing', (t) => {
  const { machine, engine } = makeMachine(bankWith())
  machine.changeTempo(5)
  t.is(machine.bank.tempo, 125)
  t.is(engine.tempo, 125)
  machine.changeTempo(500)
  t.is(machine.bank.tempo, 240)
  machine.cycleSwing()
  t.is(machine.bank.swing, 0.54)
  t.is(engine.swing, 0.54)
})

test('the octave keys move where the note keys play', (t) => {
  const { machine } = makeMachine(bankWith())
  t.is(machine.keyNote(0), 36)
  machine.changeOctave(1)
  t.is(machine.keyNote(0), 48)
  machine.changeOctave(-9)
  t.is(machine.keyNote(0), 16)
})

test('the screen sees the step being heard', (t) => {
  const { machine, advance } = makeMachine(bankWith('c2 . c2 .'))
  machine.play()
  advance(0.3)
  t.is(machine.getState().step, 2)
  machine.stop()
  t.is(machine.getState().step, undefined)
})

test('the filter alone redraws the screen about 30 times a second', (t) => {
  const bank = bankWith('c2! d#2 g2 c3! a#1 f1! f2 c2')
  let clock = 0
  const { machine, output } = makeMachine(
    // A filter that sweeps on every note.
    { ...bank, sound: { ...bank.sound, cutoff: 0.1, envMod: 0.5, decay: 0.8 } },
    { now: () => clock }
  )
  let draws = 0
  machine.subscribe(() => {
    draws++
  })
  machine.play()
  draws = 0
  // Two seconds of 15 ms polls, as the app makes, with the filter moving
  // at nearly every one.
  for (let poll = 0; poll < 133; poll++) {
    output.advance(0.015)
    clock += 0.015
    machine.tick()
  }

  // The 16 steps and about 30 filter moves a second, not every poll.
  t.true(draws >= 2 * 25)
  t.true(draws <= 2 * (34 + 8))
})

test('6 adds the pattern being edited to the song; Shift+6 takes the last off', (t) => {
  const { machine, changes } = makeMachine(bankWith('c2', 'd2', 'e2'))
  machine.addToSong()
  machine.addToSong()
  machine.selectPattern(2)
  machine.addToSong()
  t.deepEqual(machine.bank.song, [0, 0, 2])
  t.is(machine.getState().message, 'Song: 1 1 3')
  // Each change is saved with the patterns.
  t.deepEqual(changes.at(-1)!.song, [0, 0, 2])
  machine.removeFromSong()
  t.deepEqual(machine.bank.song, [0, 0])
  machine.clearSong()
  t.deepEqual(machine.bank.song, [])
  t.is(
    machine.getState().message,
    'Cleared the song · Backspace brings it back'
  )
  machine.removeFromSong()
  t.regex(machine.getState().message!, /song is empty/v)
  // A cleared song can be taken back, and cleared again with Ctrl+Y.
  machine.takeBack()
  t.deepEqual(machine.bank.song, [0, 0])
  t.is(
    machine.getState().message,
    'Brought back the song · Ctrl+Y clears it again'
  )
  machine.bringBack()
  t.deepEqual(machine.bank.song, [])
})

test('the song stops growing at 32 patterns', (t) => {
  const { machine } = makeMachine(bankWith('c2'))
  for (let count = 0; count < 33; count++) {
    machine.addToSong()
  }

  t.is(machine.bank.song.length, 32)
  t.is(machine.getState().message, 'The song is full (32 patterns)')
})

test('song mode plays the song in order and loops it', (t) => {
  const { machine, advance } = makeMachine({
    ...bankWith('c2 c2 c2 c2', 'd2 d2 d2 d2', 'e2 e2 e2 e2'),
    song: [1, 0, 1],
  })
  machine.toggleSong()
  t.true(machine.getState().songMode)
  // Stopped, song mode goes straight to the song's first pattern.
  t.is(machine.bank.current, 1)
  machine.play()
  t.is(machine.getState().songPosition, 0)
  // Look halfway through each pass.
  advance(0.25)
  const heard = [machine.bank.current]
  for (let pass = 1; pass < 5; pass++) {
    advance(0.5)
    heard.push(machine.bank.current)
  }

  t.deepEqual(heard, [1, 0, 1, 1, 0])
  t.is(machine.getState().songPosition, 1)
})

test('song mode turned on while playing starts the song after this pattern', (t) => {
  const { machine, advance } = makeMachine({
    ...bankWith('c2 c2 c2 c2', 'd2 d2 d2 d2', 'e2 e2 e2 e2'),
    song: [2, 1],
  })
  machine.play()
  advance(0.1)
  machine.toggleSong()
  t.is(machine.bank.current, 0)
  t.is(machine.getState().songPosition, undefined)
  t.is(machine.getState().message, 'Song mode: 3 2, after this pattern')
  advance(0.5)
  t.is(machine.bank.current, 2)
  t.is(machine.getState().songPosition, 0)
})

test('stop and play again starts the song from the top', (t) => {
  const { machine, advance } = makeMachine({
    ...bankWith('c2 c2 c2 c2', 'd2 d2 d2 d2'),
    song: [0, 1],
  })
  machine.toggleSong()
  machine.play()
  advance(0.6)
  t.is(machine.bank.current, 1)
  machine.stop()
  machine.play()
  t.is(machine.bank.current, 0)
  t.is(machine.getState().songPosition, 0)
})

test('picking a pattern leaves song mode; an empty song has no song mode', (t) => {
  const { machine } = makeMachine({ ...bankWith('c2', 'd2'), song: [1] })
  machine.toggleSong()
  machine.selectPattern(0)
  t.false(machine.getState().songMode)
  t.is(machine.getState().message, 'Song mode off: pattern 1 loops')
  machine.clearSong()
  machine.toggleSong()
  t.false(machine.getState().songMode)
  t.is(
    machine.getState().message,
    'The song is empty: 6 adds this pattern to it'
  )
  // Taking the last pattern off in song mode ends it.
  machine.addToSong()
  machine.toggleSong()
  machine.removeFromSong()
  t.false(machine.getState().songMode)
  t.is(machine.getState().message, 'The song is empty, so song mode is off')
})

test('Shift+A steps through the starter sounds, Default first', (t) => {
  const { machine, engine } = makeMachine(bankWith())
  t.is(starterFor(machine.bank.sound)?.name, 'Default')
  const names: string[] = []
  for (const _starter of STARTER_SOUNDS) {
    machine.nextStarterSound()
    names.push(starterFor(machine.bank.sound)?.name ?? 'none')
  }

  t.deepEqual(names, ['Sub', 'Acid', 'Pluck', 'Square', 'Default'])
  machine.nextStarterSound()
  t.is(machine.getState().message, 'Sound: Sub')
  t.is(engine.voice.sound.wave, 'square')
  t.is(engine.voice.sound.cutoff, 0.2)
})

test('a sound of your own goes to Default and comes back after Square', (t) => {
  const { machine, changes } = makeMachine(bankWith())
  machine.nextStarterSound()
  machine.nextStarterSound()
  machine.turnKnob('resonance', 0.1)
  const own = machine.bank.sound
  t.is(starterFor(own), undefined)
  machine.nextStarterSound()
  t.is(starterFor(machine.bank.sound)?.name, 'Default')
  t.deepEqual(machine.bank.sound, DEFAULT_SOUND)
  t.regex(machine.getState().message ?? '', /yours comes back after Square/v)
  for (let press = 0; press < 4; press++) {
    machine.nextStarterSound()
  }

  t.is(starterFor(machine.bank.sound)?.name, 'Square')
  machine.nextStarterSound()
  t.deepEqual(machine.bank.sound, own)
  t.is(machine.getState().message, 'Sound: your own again')
  t.deepEqual(changes.at(-1)?.sound, own)
  machine.nextStarterSound()
  t.is(starterFor(machine.bank.sound)?.name, 'Default')
})

test('a starter sound keeps the sample set picked', (t) => {
  const sample = { set: 'voice', mode: 'pitched' } as const
  const base = bankWith()
  const { machine } = makeMachine({
    ...base,
    sound: { ...base.sound, wave: 'square', sample },
  })
  machine.nextStarterSound()
  t.is(starterFor(machine.bank.sound)?.name, 'Default')
  t.deepEqual(machine.bank.sound.sample, sample)
})

test('the starter sounds are in range and each its own', (t) => {
  for (const { name, sound } of STARTER_SOUNDS) {
    for (const knob of KNOBS) {
      t.is(clampKnob(sound[knob]), sound[knob], `${name} ${knob}`)
    }
  }

  t.is(new Set(STARTER_SOUNDS.map(({ name }) => name)).size, 5)
  for (const { name, sound } of STARTER_SOUNDS) {
    t.is(starterFor({ ...sound })?.name, name)
  }
})

test('Capture writes the notes just played into the line, as one change', (t) => {
  const { machine, advance } = makeMachine(bankWith())
  machine.capture()
  t.regex(machine.getState().message ?? '', /^Play the line/v)
  machine.play()
  advance(0.27)
  machine.pressButton('capture')
  t.regex(machine.getState().message ?? '', /^Nothing to capture/v)
  machine.noteDown(41, false)
  machine.noteUp(41)
  advance(0.33)
  machine.noteDown(43, true)
  machine.noteUp(43)
  t.true(machine.pattern.steps.every((step) => !step.on))
  machine.pressButton('capture')
  t.regex(machine.getState().message ?? '', /^Captured 2 notes into the line/v)
  t.like(machine.pattern.steps[2], { on: true, note: 41, accent: false })
  t.like(machine.pattern.steps[5], { on: true, note: 43, accent: true })
  machine.takeBack()
  t.true(machine.pattern.steps.every((step) => !step.on))
  machine.stop()
})

const held = (machine: ReturnType<typeof makeMachine>['machine']) =>
  machine.pattern.steps
    .slice(0, machine.pattern.length)
    .map(({ on, note, slide }) => (on ? `${note}${slide ? '~' : ''}` : '.'))

/**
A machine recording from the top of an empty line, and a way to let steps go
by as the poll would.
*/
const recording = () => {
  const made = makeMachine(bankWith(), { countIn: 0 })
  const { machine, output } = made
  machine.toggleRecord()
  const steps = (count: number) => {
    for (let part = 0; part < count * 8; part++) {
      output.advance(machine.engine.stepFrames / 8 / machine.engine.sampleRate)
      machine.tick()
    }
  }

  steps(0.125)
  return { ...made, steps }
}

test('a key held while recording is written for as long as it is held', (t) => {
  const { machine, steps } = recording()
  machine.noteDown(40, true)
  steps(4)
  machine.noteUp(40)
  steps(1)
  machine.noteDown(43, false)
  machine.noteUp(43)
  t.deepEqual(held(machine).slice(0, 7), [
    '40~',
    '40~',
    '40~',
    '40',
    '.',
    '43',
    '.',
  ])
  t.true(machine.pattern.steps[0]!.accent)
  t.false(machine.pattern.steps[1]!.accent)
  machine.takeBack()
  machine.takeBack()
  t.true(
    held(machine).every((step) => step === '.'),
    'one change each'
  )
  machine.bringBack()
  t.is(held(machine)[3], '40')
  machine.dispose()
})

test('a note taken back while its key is down stays out of the line', (t) => {
  const { machine, steps } = recording()
  machine.noteDown(40, false)
  steps(2)
  machine.takeBack()
  steps(3)
  machine.noteUp(40)
  t.true(held(machine).every((step) => step === '.'))
  machine.dispose()
})

test('a held note stops where the line comes round to it', (t) => {
  const { machine, steps } = recording()
  machine.noteDown(40, false)
  steps(20)
  machine.noteUp(40)
  t.deepEqual(held(machine), [...Array.from({ length: 15 }, () => '40~'), '40'])
  machine.dispose()
})

test('a held line sounds without a gap', (t) => {
  const { machine, output, steps } = recording()
  machine.noteDown(40, false)
  steps(4)
  machine.noteUp(40)
  machine.stop()
  output.advance(1)
  output.heard = []
  machine.play()
  output.advance((4 * machine.engine.stepFrames) / RATE)
  const block = Math.round(machine.engine.stepFrames / 4)
  for (let at = block; at < 14 * block; at += block) {
    t.true(rms(output.heard.slice(at, at + block)) > 0.005, String(at))
  }

  machine.dispose()
})

test('letting go of a key goes back to the one held under it', (t) => {
  const { machine, steps } = recording()
  machine.noteDown(40, false)
  steps(2)
  machine.noteDown(47, false)
  steps(2)
  machine.noteBack(40)
  machine.noteUp(47)
  t.true(machine.engine.voice.sounding)
  steps(2)
  machine.noteUp(40)
  t.deepEqual(held(machine).slice(0, 7), [
    '40~',
    '40',
    '47~',
    '47',
    '40~',
    '40',
    '.',
  ])
  machine.dispose()
})

test('a held note played over the line is captured as long as it was', (t) => {
  const { machine, steps } = recording()
  machine.toggleRecord()
  machine.noteDown(40, false)
  steps(3)
  machine.noteUp(40)
  steps(1)
  machine.capture()
  t.deepEqual(held(machine).slice(0, 4), ['40~', '40~', '40', '.'])
  machine.dispose()
})
