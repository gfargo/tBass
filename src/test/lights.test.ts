import test from 'ava'
import { controllerShow } from '../lights.js'

test('the controller says what the machine is doing', (t) => {
  const line = (state: Partial<Parameters<typeof controllerShow>[0]>) =>
    controllerShow({
      playing: false,
      recording: false,
      countingIn: undefined,
      muted: false,
      songMode: false,
      bank: { current: 1 },
      ...state,
    }).screen
  t.deepEqual(line({}), ['tBass', 'pattern 2'])
  t.is(line({ songMode: true })?.[1], 'song')
  t.is(line({ recording: true })?.[1], 'pattern 2', 'only armed')
  t.is(line({ playing: true, recording: true })?.[1], '* RECORDING')
})
