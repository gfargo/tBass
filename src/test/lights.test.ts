import test from 'ava'
import { controllerShow } from '../lights.js'
import { STARTER_SOUNDS } from '../sound.js'

test('the controller says what the machine is doing', (t) => {
  const line = (state: Partial<Parameters<typeof controllerShow>[0]>) =>
    controllerShow({
      playing: false,
      recording: false,
      countingIn: undefined,
      muted: false,
      songMode: false,
      queued: undefined,
      bank: { current: 1, sound: STARTER_SOUNDS[0]!.sound },
      ...state,
    }).screen
  t.deepEqual(line({}), ['tBass pat 2', 'stopped'])
  t.is(line({ queued: 3 })?.[0], 'tBass pat 4', 'the one that waits')
  t.is(line({ songMode: true })?.[1], 'song')
  t.is(line({ recording: true })?.[1], 'stopped', 'only armed')
  t.is(line({ playing: true, recording: true })?.[1], '* RECORDING')
})
