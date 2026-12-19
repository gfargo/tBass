import test from 'ava'
import type { SyncGrid } from '@gfargo/tsoundkit/sync'
import { fitHeader as fitParts } from '@gfargo/tsoundkit/header'
import { createBank } from '../bank.js'
import type { SyncPort } from '@gfargo/tsoundkit/sync'
import { headerParts } from '../ui/app.js'
import { makeMachine, RATE } from './helpers.js'

const headerText = (parts: ReadonlyArray<{ text: string }>) =>
  parts.map((part) => part.text).join('  ')

/**
The header as text, every part kept, as a wide terminal shows it.
*/
const headerAt = (state: Parameters<typeof headerParts>[0]) =>
  headerText(headerParts(state, undefined, 200))

/**
A machine linked to the other apps, on a grid whose next bar is 1.9 s
away: nearly four beats at 120 BPM. The link's clock is the engine's.
*/
const syncedMachine = (options: { countIn?: number } = {}) => {
  const grid: SyncGrid = { tempo: 120, beatsPerBar: 4, anchor: 1.9 }
  let frame = () => 0
  const link: SyncPort = {
    grid,
    role: 'follower',
    apps: ['tdrums', 'tbass'],
    get now() {
      return frame()
    },
    setTempo() {
      // The grid stays as it is.
    },
    onChange: () => () => {
      // Nothing to stop listening to.
    },
    close() {
      // Nothing to close.
    },
  }
  const made = makeMachine(createBank(), { ...options, sync: link })
  frame = () => made.engine.frame / RATE
  return made
}

test('following the others, the header counts down the beats to the bar', (t) => {
  const { machine, advance } = syncedMachine()
  machine.togglePlay()
  t.true(machine.playing)
  const state = machine.getState()
  t.not(state.barWait, undefined)
  t.regex(
    headerAt(state),
    /^tBass {2}starts on the next bar, in 4 beats {2}120 BPM/v
  )
  advance(0.6)
  t.regex(headerAt(machine.getState()), /starts on the next bar, in 3 beats/v)
  advance(0.9)
  t.regex(
    headerAt(machine.getState()),
    /starts on the next bar, in 1 beat {2}/v
  )
  t.is(machine.getState().step, undefined)
  // On the downbeat: playing, the first step heard.
  advance(0.5)
  t.is(machine.getState().barWait, undefined)
  t.is(machine.getState().step, 0)
  t.regex(headerAt(machine.getState()), /▶ playing/v)
  machine.dispose()
})

test('the countdown takes only the room the line has spare', (t) => {
  const { machine } = syncedMachine()
  machine.togglePlay()
  const state = machine.getState()
  const playing = fitParts(
    headerParts({ ...state, barWait: undefined }, undefined, 60),
    60
  )
  const waiting = fitParts(headerParts(state, undefined, 60), 60)
  // The same parts as while playing, the label swapped for the wait.
  t.deepEqual(
    waiting.map((part) => part.text).slice(2),
    playing.map((part) => part.text).slice(2)
  )
  t.not(waiting[1]!.text, '▶ playing')
  t.true(headerText(waiting).length <= 60)
  // At its narrowest, the beats left, no wider than the label.
  const narrow = fitParts(headerParts(state, undefined, 10), 10)
  t.regex(headerText(narrow), /^tBass {2}in 4 {2}120 BPM/v)
  machine.dispose()
})

test('with a count-in, the countdown runs until the first click', (t) => {
  const { machine, advance } = syncedMachine({ countIn: 1 })
  machine.toggleRecord()
  // Waiting for the bar, the count-in hasn't begun and REC is dim.
  t.is(machine.getState().countingIn, undefined)
  t.not(machine.getState().barWait, undefined)
  const waiting = headerParts(machine.getState(), undefined, 200)
  t.false(headerText(waiting).includes('count-in'))
  t.true(waiting.some((part) => part.text === '● REC' && part.dim === true))
  advance(2)
  // The clicks have begun: the count-in takes over.
  t.is(machine.getState().barWait, undefined)
  t.is(machine.getState().countingIn, 4)
  machine.dispose()
})

test('on its own, play starts at once and never counts down', (t) => {
  const { machine, advance } = makeMachine(createBank(), { countIn: 1 })
  machine.togglePlay()
  t.is(machine.getState().barWait, undefined)
  t.is(machine.waitingForBar(), undefined)
  advance(0.1)
  t.is(machine.getState().barWait, undefined)
  machine.togglePlay()
  machine.toggleRecord()
  t.is(machine.getState().barWait, undefined)
  t.is(machine.getState().countingIn, 4)
  machine.dispose()
})
