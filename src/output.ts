import {
  openOutput as openAppOutput,
  type AppOutput,
  type OpenOutputOptions as AppOutputOptions,
} from '@gfargo/tsoundkit/output'
import type { Renderer } from '@gfargo/tsoundkit/stream'
import { CHANNELS } from './engine/engine.js'

export {
  outputNameProblem,
  outputNameReason,
  outputNames,
} from '@gfargo/tsoundkit/output'

export const SAMPLE_RATE = 44_100

/**
Where the sound goes, as the rest of tBass sees it.
*/
export type AudioOutput = Pick<
  AppOutput,
  | 'kind'
  | 'name'
  | 'sound'
  | 'latency'
  | 'onProblem'
  | 'onNotice'
  | 'heardFrame'
  | 'playFrame'
  | 'close'
>

export type OpenOutputOptions = Pick<
  AppOutputOptions,
  | 'prefer'
  | 'stream'
  | 'latency'
  | 'playerBuffer'
  | 'platform'
  | 'isInstalled'
  | 'fx'
>

/**
Start the first player that's installed and plays, or go silent and say
why.
*/
export const openOutput = async (
  renderer: Renderer,
  options: OpenOutputOptions = {}
) =>
  openAppOutput(renderer, {
    ...options,
    appName: 'tBass',
    sampleRate: SAMPLE_RATE,
    channels: CHANNELS,
  })
