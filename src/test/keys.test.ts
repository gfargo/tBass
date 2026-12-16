import test from 'ava'
import { unexpectedKeyDifferences } from '@gfargo/tsoundkit/keymap'
import { APP_KEYS, KEYS, noteOffset, sharedAction } from '../ui/keys.js'

// The known list in tSoundKit has what tBass keeps on purpose (no layers
// or grid, plain / for help, letters tDrums uses); clashes are checked too.
test('tBass keys differ from the shared ones only in the known ways', (t) => {
  t.deepEqual(unexpectedKeyDifferences('tbass', KEYS, APP_KEYS), [])
})

test('a new tBass key on a shared key would show up', (t) => {
  const stray = { keys: [{ char: '8' }], label: 'stray' }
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
    {
      status: 'unexpected',
      difference: {
        kind: 'ownKey',
        own: 'stray',
        key: '8',
        action: 'snapLoop',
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
