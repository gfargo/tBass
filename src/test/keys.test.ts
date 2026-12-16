import test from 'ava'
import { knownKeyMap, unexpectedKeyDifferences } from '@gfargo/tsoundkit/keymap'
import {
  APP_KEYS,
  KEYS,
  noteOffset,
  sharedAction,
  SONG_KEYS,
} from '../ui/keys.js'

// The known list in tSoundKit has what tBass keeps on purpose (no layers
// or grid, plain / for help, letters tDrums uses); clashes are checked too.
test('tBass keys differ from the shared ones only in the known ways', (t) => {
  t.deepEqual(unexpectedKeyDifferences('tbass', KEYS, APP_KEYS), [])
})

test('a new tBass key on a shared key would show up', (t) => {
  const stray = { keys: [{ char: '8', shift: false }], label: 'stray' }
  t.deepEqual(unexpectedKeyDifferences('tbass', KEYS, { ...APP_KEYS, stray }), [
    {
      status: 'unexpected',
      difference: {
        kind: 'ownKey',
        own: 'stray',
        key: '8',
        action: 'quantize',
      },
    },
  ])
})

test('the note keys run a semitone apart from C', (t) => {
  t.is(noteOffset('z'), 0)
  t.is(noteOffset('s'), 1)
  t.is(noteOffset('m'), 11)
  t.is(noteOffset('q'), undefined)
  t.is(noteOffset(''), undefined)
})

test('the shared keys do what they do in the other apps', (t) => {
  const press = (char: string, name?: 'return' | 'space' | 'backspace') => ({
    char,
    name,
    shift: false,
    ctrl: false,
    meta: false,
    type: undefined,
  })
  t.is(sharedAction(press('', 'space')), 'playStop')
  t.is(sharedAction(press('', 'return')), 'record')
  t.is(sharedAction(press('', 'backspace')), 'takeBackNote')
  t.is(sharedAction(press('9')), 'exportMidi')
  t.is(sharedAction(press('z')), undefined)
})

test('Ctrl+Y brings back; Y alone is still a knob key', (t) => {
  const press = (ctrl: boolean) => ({
    char: 'y',
    name: undefined,
    shift: false,
    ctrl,
    meta: false,
    type: undefined,
  })
  t.is(sharedAction(press(true)), 'bringBack')
  t.is(sharedAction(press(false)), undefined)
})

test('? and plain / open the help, as in tPiano and tDrums', (t) => {
  const press = (shift: boolean) => ({
    char: '/',
    name: undefined,
    shift,
    ctrl: false,
    meta: false,
    type: undefined,
  })
  t.is(sharedAction(press(true)), 'help')
  t.is(sharedAction(press(false)), 'help')
})

test('the shared keys are the ones tSoundKit expects of tBass', (t) => {
  const keysOf = (map: typeof KEYS) =>
    Object.fromEntries(
      Object.entries(map).map(([action, { keys }]) => [action, keys])
    )
  t.deepEqual(keysOf(KEYS), keysOf(knownKeyMap('tbass')))
})

test('` opens the sample sets, and the song is on 6 and 7', (t) => {
  const press = (char: string, shift = false) => ({
    char,
    name: undefined,
    shift,
    ctrl: false,
    meta: false,
    type: undefined,
  })
  t.is(sharedAction(press('`')), 'sampleSets')
  t.is(sharedAction(press('`', true)), undefined)
  t.is(sharedAction(press('k')), undefined)
  t.deepEqual(SONG_KEYS, { add: '6', play: '7' })
  t.is(sharedAction(press('7')), undefined)
  t.is(sharedAction(press('7', true)), undefined)
  t.false('samples' in APP_KEYS)
})
