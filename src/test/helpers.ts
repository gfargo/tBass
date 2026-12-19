import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { SoundState } from '@gfargo/tsoundkit/header'
import { saveSliceSet } from '@gfargo/tsoundkit/slices'
import { createBank, type Bank } from '../bank.js'
import { BassEngine, CHANNELS } from '../engine/engine.js'
import { BassMachine, type MachineOptions } from '../machine.js'
import type { AudioOutput } from '../output.js'
import { noteFrequency } from '../pattern.js'

export const RATE = 8000

/**
An output with no sound whose clock moves only when a test renders: the
frame heard is the frame rendered last, with no latency.
*/
export class FakeOutput implements AudioOutput {
  readonly kind = 'silent'
  readonly name = 'test'
  sound: SoundState = { player: 'test' }
  latency = 0
  onProblem?: (message: string) => void
  onNotice?: (message: string) => void
  closed = false
  /**
  Everything rendered, mixed to one channel.
  */
  heard: number[] = []

  constructor(readonly engine: BassEngine) {}

  heardFrame(): number {
    return this.engine.frame
  }

  playFrame(): number {
    return this.engine.frame
  }

  /**
  Render `seconds` of audio, in small blocks as a player would ask.
  */
  advance(seconds: number, block = 128): void {
    let frames = Math.round(seconds * this.engine.sampleRate)
    while (frames > 0) {
      const count = Math.min(block, frames)
      const audio = this.engine.render(count)
      for (let index = 0; index < count; index++) {
        this.heard.push(audio[index * CHANNELS]!)
      }

      frames -= count
    }
  }

  close(): void {
    this.closed = true
  }
}

/**
A machine on a fake output, with no polling: tests call `tick`.
*/
export const makeMachine = (
  bank: Bank = createBank(),
  options: Partial<MachineOptions> = {}
) => {
  const engine = new BassEngine(
    RATE,
    () => bank.patterns[bank.current]!,
    bank.sound
  )
  const output = new FakeOutput(engine)
  const changes: Bank[] = []
  const machine = new BassMachine({
    bank,
    engine,
    output,
    pollMs: 0,
    onBankChange(next) {
      changes.push(next)
    },
    ...options,
  })
  /**
  Render and let the machine see where play has got to.
  */
  const advance = (seconds: number) => {
    output.advance(seconds)
    machine.tick()
  }

  return { machine, engine, output, changes, advance }
}

export const rms = (
  samples: ArrayLike<number>,
  from = 0,
  to = samples.length
) => {
  let sum = 0
  for (let index = from; index < to; index++) {
    sum += samples[index]! ** 2
  }

  return Math.sqrt(sum / Math.max(1, to - from))
}

/**
A new, empty folder for sample sets.
*/
export const sampleFolder = (): string =>
  fs.mkdtempSync(path.join(os.tmpdir(), 'tbass-sets-'))

/**
A tone at `note`, fading over `seconds`, as a sampler would record it.
*/
export const tone = (note: number, seconds = 0.6, sampleRate = RATE) => {
  const hertz = noteFrequency(note)
  return Float32Array.from(
    { length: Math.round(seconds * sampleRate) },
    (_, index) =>
      0.5 *
      Math.sin((2 * Math.PI * hertz * index) / sampleRate) *
      Math.exp((-2 * index) / (seconds * sampleRate))
  )
}

/**
Save a set in `directory` with one slice for each of `notes`, each a tone
at its note, times its `levels` (1 where none is given), and with its
`loops` range where one is given. A note given as undefined is a slice with
no note.
*/
export const saveToneSet = (
  directory: string,
  name: string,
  notes: ReadonlyArray<number | undefined>,
  {
    kind = 'instrument',
    seconds = 0.6,
    levels = [],
    loops,
  }: {
    kind?: 'hits' | 'instrument'
    seconds?: number
    levels?: readonly number[]
    loops?: ReadonlyArray<{ start: number; end: number } | undefined>
  } = {}
) => {
  const parts = notes.map((note, index) =>
    tone(note ?? 60, seconds).map((value) => value * (levels[index] ?? 1))
  )
  const data = new Float32Array(
    parts.reduce((sum, part) => sum + part.length, 0)
  )
  const markers: number[] = []
  let at = 0
  for (const part of parts) {
    if (at > 0) {
      markers.push(at)
    }

    data.set(part, at)
    at += part.length
  }

  return saveSliceSet(
    name,
    { data, sampleRate: RATE, trim: { start: 0, end: data.length }, markers },
    { directory, kind, notes, loops, fadeIn: 0, fadeOut: 0 }
  )
}
