import test from 'ava'
import { keyPress, namedKey } from '@gfargo/tsoundkit/testing'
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
  t.is(sharedAction(namedKey('space')), 'playStop')
  t.is(sharedAction(namedKey('return')), 'record')
  t.is(sharedAction(namedKey('backspace')), 'takeBackNote')
  t.is(sharedAction(keyPress('9')), 'exportMidi')
  t.is(sharedAction(keyPress('z')), undefined)
})

test('Ctrl+Y brings back; Y alone is still a knob key', (t) => {
  t.is(sharedAction(keyPress('y', { ctrl: true })), 'bringBack')
  t.is(sharedAction(keyPress('y')), undefined)
})

test('? and plain / open the help, as in tPiano and tDrums', (t) => {
  t.is(sharedAction(keyPress('/', { shift: true })), 'help')
  t.is(sharedAction(keyPress('/')), 'help')
})

test('the shared keys are the ones tSoundKit expects of tBass', (t) => {
  const keysOf = (map: typeof KEYS) =>
    Object.fromEntries(
      Object.entries(map).map(([action, { keys }]) => [action, keys])
    )
  t.deepEqual(keysOf(KEYS), keysOf(knownKeyMap('tbass')))
})

test('` opens the sample sets, and the song is on 6 and 7', (t) => {
  t.is(sharedAction(keyPress('`')), 'sampleSets')
  t.is(sharedAction(keyPress('`', { shift: true })), undefined)
  t.is(sharedAction(keyPress('k')), undefined)
  t.deepEqual(SONG_KEYS, { add: '6', play: '7' })
  t.is(sharedAction(keyPress('7')), undefined)
  t.is(sharedAction(keyPress('7', { shift: true })), undefined)
  t.false('samples' in APP_KEYS)
})
