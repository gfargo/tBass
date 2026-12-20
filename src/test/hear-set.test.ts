import test from 'ava'
import type { KeyPress } from '@gfargo/tsoundkit/keys'
import {
  delay,
  eventually,
  keyPress,
  temporaryFolder,
} from '@gfargo/tsoundkit/testing'
import { createAudioWorker, type JobResult } from '@gfargo/tsoundkit/worker'
import { createBank } from '../bank.js'
import type { MachineOptions } from '../machine.js'
import { emptyPattern } from '../pattern.js'
import { Controls } from '../ui/controls.js'
import { makeMachine, saveToneSet } from './helpers.js'

const press = (char: string, change: Partial<KeyPress> = {}) =>
  keyPress(char, { type: 'press', ...change })

const down = press('', { name: 'down' })
const tab = press('', { name: 'tab' })
const NOTE = 48

/**
A machine on a folder of three sets, each a tone at its own note. `worker`
reads the sets marked in the picker; by default the machine reads them
in its own thread, as where no threads can start.
*/
type Worker = NonNullable<MachineOptions['worker']>

const setup = (worker?: Worker) => {
  const directory = temporaryFolder('tbass-hear-')
  saveToneSet(directory, 'last', [40])
  saveToneSet(directory, 'high', [60])
  saveToneSet(directory, 'low', [45])
  const base = createBank()
  const bank = { ...base, patterns: base.patterns.map(() => emptyPattern()) }
  const context = makeMachine(bank, {
    sampleDirectory: directory,
    ...(worker !== undefined && { worker }),
  })
  return { directory, ...context }
}

/**
The inline worker, counting the sets it is asked to read. With a `gate`,
each read waits for it, and a read that is cancelled first ends at once.
*/
const countingWorker = (gate?: () => Promise<void>) => {
  const real = createAudioWorker({ inline: true })
  const counts = { runs: 0, cancels: 0 }
  const worker = {
    lane() {
      const lane = real.lane()
      let cancelPending: (() => void) | undefined
      const cancel = () => {
        if (cancelPending !== undefined) {
          counts.cancels++
          cancelPending()
          cancelPending = undefined
        }

        lane.cancel()
      }

      return {
        cancel,
        async run(name: 'loadSliceSet', input: never, options?: never) {
          counts.runs++
          if (gate === undefined) {
            return lane.run(name, input, options)
          }

          cancel()
          const cancelled = Promise.withResolvers<JobResult<never>>()
          cancelPending = () => {
            cancelled.resolve({
              ok: false,
              reason: 'cancelled',
              error: 'cancelled',
            })
          }

          const read = (async () => {
            await gate()
            const result = await lane.run(name, input, options)
            cancelPending = undefined
            return result
          })()
          return Promise.race([cancelled.promise, read]) as never
        },
      }
    },
  } as unknown as Worker
  return { worker, counts }
}

/**
What the speakers play of `note` held for `seconds`.
*/
const playNote = (
  { machine, output }: ReturnType<typeof setup>,
  seconds = 0.3
): number[] => {
  const start = output.heard.length
  machine.hearNote(NOTE, false)
  output.advance(seconds)
  machine.noteUp(NOTE)
  output.advance(0.1)
  return output.heard.slice(start)
}

const same = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length &&
  a.every((value, index) => Math.abs(value - b[index]!) < 1e-6)

const energy = (heard: readonly number[]): number =>
  heard.reduce((sum, value) => sum + value * value, 0)

const hearing = (context: ReturnType<typeof setup>) =>
  context.engine.hearing.source?.name

test('the keys play the set marked, once it is read', async (t) => {
  // The same note on a machine that is playing the set.
  const playing = setup()
  t.is(playing.machine.pickSampleSet('high', 'pitched'), undefined)
  const expected = playNote(playing)

  const context = setup()
  context.machine.hearSet('high', 'pitched')
  t.true(await eventually(() => hearing(context) === 'high'))
  const heard = playNote(context)
  t.true(energy(heard) > 0.01)
  t.true(same(heard, expected), 'as if the set were loaded')
  // The set playing is still the oscillator.
  t.is(context.machine.bank.sound.wave, 'saw')
  t.is(context.machine.bank.sound.sample, undefined)
  playing.machine.dispose()
  context.machine.dispose()
})

test('until the marked set is ready the keys play the current sound', (t) => {
  const plain = setup()
  const expected = playNote(plain)
  const context = setup()
  context.machine.hearSet('high', 'pitched')
  t.is(hearing(context), undefined, 'not read yet')
  const heard = playNote(context)
  t.true(energy(heard) > 0.01)
  t.true(same(heard, expected))
  plain.machine.dispose()
  context.machine.dispose()
})

test('the set playing is not read again for the keys', async (t) => {
  const { worker, counts } = countingWorker()
  const context = setup(worker)
  context.machine.pickSampleSet('high', 'pitched')
  context.machine.hearSet('high', 'pitched')
  await delay(50)
  t.is(counts.runs, 0)
  t.is(hearing(context), undefined)
  // The same set the other way is another sound to read.
  context.machine.hearSet('high', 'keys')
  t.true(await eventually(() => hearing(context) === 'high'))
  t.is(counts.runs, 1)
  t.is(context.engine.hearing.source?.mode, 'keys')
  context.machine.dispose()
})

test('moving the mark cancels a read that has not finished', async (t) => {
  const first = Promise.withResolvers<void>()
  let open = first.promise
  const { worker, counts } = countingWorker(async () => open)
  const context = setup(worker)
  context.machine.hearSet('high', 'pitched')
  context.machine.hearSet('low', 'pitched')
  t.is(counts.cancels, 1, 'the first read was cancelled')
  first.resolve()
  t.true(await eventually(() => hearing(context) === 'low'))
  await delay(50)
  t.is(hearing(context), 'low', 'the cancelled one never arrives')

  // Closing the picker cancels the one reading.
  open = Promise.withResolvers<void>().promise
  context.machine.hearSet('last', 'pitched')
  t.is(hearing(context), undefined, 'cleared as soon as the mark moves')
  context.machine.hearSet(undefined)
  t.is(counts.cancels, 2)
  t.is(hearing(context), undefined)
  context.machine.dispose()
})

test('the last two sets heard are kept for moving back', async (t) => {
  const { worker, counts } = countingWorker()
  const context = setup(worker)
  const { machine } = context
  for (const name of ['high', 'low']) {
    machine.hearSet(name, 'pitched')
    // eslint-disable-next-line no-await-in-loop
    t.true(await eventually(() => hearing(context) === name))
  }

  t.is(counts.runs, 2)
  machine.hearSet('high', 'pitched')
  t.is(hearing(context), 'high', 'at once, with nothing read')
  machine.hearSet('low', 'pitched')
  t.is(hearing(context), 'low')
  t.is(counts.runs, 2)
  // A third set pushes out the one heard longest ago.
  machine.hearSet('last', 'pitched')
  t.true(await eventually(() => hearing(context) === 'last'))
  t.is(counts.runs, 3)
  machine.hearSet('low', 'pitched')
  t.is(hearing(context), 'low')
  machine.hearSet('high', 'pitched')
  t.is(hearing(context), undefined, 'read again')
  t.true(await eventually(() => hearing(context) === 'high'))
  t.is(counts.runs, 4)
  machine.dispose()
})

test('the picker has the keys play the marked set, and closing ends it', async (t) => {
  const context = setup()
  const { machine } = context
  const controls = new Controls({ machine })
  controls.handle(press('`'))
  const marked = () => {
    const picker = controls.getState().picker!
    return picker.sets[picker.index]!.name
  }

  const first = marked()
  // The set marked first isn't playing, so it is read for the keys.
  t.true(await eventually(() => hearing(context) === first))
  controls.handle(down)
  t.is(
    hearing(context),
    undefined,
    'the old set is not played for the new mark'
  )
  const second = marked()
  t.true(await eventually(() => hearing(context) === second))

  // A key sounds the marked set, and writes nothing.
  const before = machine.bank
  const heard = playNote(context)
  t.true(energy(heard) > 0.01)
  t.is(machine.bank, before)

  // Tab plays it the other way: read again.
  controls.handle(tab)
  t.is(hearing(context), undefined)
  t.true(await eventually(() => context.engine.hearing.source?.mode === 'keys'))
  controls.handle(press('', { name: 'escape' }))
  t.is(controls.getState().picker, undefined)
  t.is(hearing(context), undefined)
  controls.dispose()
  machine.dispose()
})

test('on a thread of the worker the set is read the same', async (t) => {
  const worker = createAudioWorker()
  const inline = setup()
  inline.machine.hearSet('high', 'pitched')
  t.true(await eventually(() => hearing(inline) === 'high'))
  const expected = playNote(inline)

  const context = setup(worker)
  context.machine.hearSet('high', 'pitched')
  t.true(await eventually(() => hearing(context) === 'high', { ms: 10_000 }))
  t.true(same(playNote(context), expected))
  inline.machine.dispose()
  context.machine.dispose()
  await worker.close()
})
