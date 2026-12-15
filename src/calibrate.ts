import type {
  LatencyCheckClock,
  LatencyMeasurement,
} from '@gfargo/tsoundkit/calibrate'
import { clickSounds } from '@gfargo/tsoundkit/click'
import type { Renderer } from '@gfargo/tsoundkit/stream'
import { CHANNELS } from './engine/engine.js'

/**
What the latency check plays: the shared click and nothing else, each one
on the exact frame it was asked for.
*/
export class ClickTrack implements Renderer {
  /**
  The next frame `render` produces.
  */
  frame = 0
  volume = 0.55
  private readonly clicks: { high: Float32Array; low: Float32Array }
  /**
  Clicks still to play or still ringing, by the frame they start on.
  */
  private waiting: Array<{ at: number; sound: Float32Array }> = []

  constructor(readonly sampleRate: number) {
    this.clicks = clickSounds(sampleRate)
  }

  /**
  Play a click starting at `frame`: the higher one for the first beat of a
  bar.
  */
  schedule(frame: number, accent: boolean): void {
    this.waiting.push({
      at: Math.max(this.frame, Math.round(frame)),
      sound: accent ? this.clicks.high : this.clicks.low,
    })
  }

  render(frames: number): Float32Array {
    const output = new Float32Array(frames * CHANNELS)
    const from = this.frame
    const to = from + frames
    for (const { at, sound } of this.waiting) {
      const start = Math.max(from, at)
      const end = Math.min(to, at + sound.length)
      for (let frame = start; frame < end; frame++) {
        const value = sound[frame - at]! * this.volume
        for (let channel = 0; channel < CHANNELS; channel++) {
          output[(frame - from) * CHANNELS + channel] = value
        }
      }
    }

    this.waiting = this.waiting.filter(
      ({ at, sound }) => at + sound.length > to
    )
    this.frame = to
    return output
  }
}

/**
The part of an audio stream a latency check reads.
*/
export type ClockStream = {
  readonly sampleRate: number
  readonly renderDelay: number
  now(): number
}

/**
The clock for a check on a stream: clicks go into the track at the frame for
their time, and taps read the time of the sound reaching the player, with
the time it spends in the app left out, since the stream adds that again on
top of the saved latency.
*/
export const streamClock = (
  stream: ClockStream,
  track: ClickTrack
): LatencyCheckClock => ({
  now: () => stream.now() - stream.renderDelay / stream.sampleRate,
  click(time, accent) {
    track.schedule(time * track.sampleRate, accent)
  },
})

/**
A latency in words: `62 ms`.
*/
export const describeLatency = (latency: number): string =>
  `${Math.round(latency * 1000)} ms`

/**
A failed measurement's problem as short lines: what went wrong, then what
to do.
*/
export const problemLines = (problem: string): string[] =>
  problem
    .replace(/^Only 0 taps /v, 'No taps ')
    .replace(/^Only 1 taps /v, 'Only 1 tap ')
    .replace(/at least \d+$/v, (text) => `${text} clicks`)
    .split('; ')
    .map((part) => `${part[0]!.toUpperCase()}${part.slice(1)}.`)

/**
What a finished check says first: the latency, or that it couldn't measure
one.
*/
export const resultHeadline = (result: LatencyMeasurement): string =>
  result.ok
    ? `Your sound plays ${describeLatency(result.latency)} late.`
    : problemLines(result.problem)[0]!
