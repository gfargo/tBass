import { createBank, type Bank } from '../bank.js'
import { BassEngine, CHANNELS } from '../engine/engine.js'
import { BassMachine, type MachineOptions } from '../machine.js'
import type { AudioOutput } from '../output.js'

export const RATE = 8000

/**
An output with no sound whose clock moves only when a test renders: the
frame heard is the frame rendered last, with no latency.
*/
export class FakeOutput implements AudioOutput {
  readonly kind = 'silent'
  readonly name = 'test'
  noPlayer = false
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
