import { copyTitle } from '@gfargo/tsoundkit/copies'
import { appScreen, type MidiShow } from '@gfargo/tsoundkit/midi-input'
import type { MachineState } from './machine.js'
import { starterFor } from './sound.js'

/**
What a controller with a screen shows of the machine.
*/
export const controllerShow = (
  state: Pick<
    MachineState,
    'playing' | 'recording' | 'countingIn' | 'muted' | 'songMode' | 'queued'
  > & { readonly bank: Pick<MachineState['bank'], 'current' | 'sound'> }
): MidiShow => {
  const starter = starterFor(state.bank.sound)?.name
  return {
    screen: appScreen(
      `${copyTitle('tBass')} pat ${(state.queued ?? state.bank.current) + 1}`,
      {
        recording: state.playing && state.recording,
        countingIn: state.countingIn !== undefined,
        playing: state.playing,
        muted: state.muted,
        idle: state.songMode ? 'song' : 'stopped',
      }
    ),
    ...(starter !== undefined && { picked: starter }),
  }
}
