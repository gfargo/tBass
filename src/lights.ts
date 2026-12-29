import { appScreen, type MidiShow } from '@gfargo/tsoundkit/midi-input'
import type { MachineState } from './machine.js'

/**
What a controller with a screen shows of the machine.
*/
export const controllerShow = (
  state: Pick<
    MachineState,
    'playing' | 'recording' | 'countingIn' | 'muted' | 'songMode'
  > & { readonly bank: Pick<MachineState['bank'], 'current'> }
): MidiShow => ({
  screen: appScreen('tBass', {
    recording: state.playing && state.recording,
    countingIn: state.countingIn !== undefined,
    playing: state.playing,
    muted: state.muted,
    idle: state.songMode ? 'song' : `pattern ${state.bank.current + 1}`,
  }),
})
