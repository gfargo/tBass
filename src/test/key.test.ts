import test from 'ava'
import { playKey } from '@gfargo/tsoundkit/scales'
import { keyPress } from '@gfargo/tsoundkit/testing'
import { Controls } from '../ui/controls.js'
import { makeMachine } from './helpers.js'

test('in a key, letters and a MIDI keyboard play only its notes', (t) => {
  playKey.set('D celtic')
  const { machine, engine } = makeMachine()
  const played: string[] = []
  engine.soloDown = (note) => {
    played.push(`on ${note % 12}`)
  }

  engine.noteUp = (note) => {
    played.push(`off ${note % 12}`)
  }

  const controls = new Controls({
    machine,
    async onSuspend() {
      // Nothing to suspend.
    },
  })
  // S is C#, between C and D.
  controls.handle(keyPress('s', { type: 'press' }))
  controls.handle(keyPress('s', { type: 'release' }))
  const midi = { device: 'Keys', channel: 0, key: 'midi 0 0 46', note: 46 }
  controls.handleMidi({ type: 'noteOn', ...midi, velocity: 80 })
  controls.handleMidi({ type: 'noteOff', ...midi })
  t.deepEqual(played, ['on 0', 'off 0', 'on 9', 'off 9'])
  playKey.set('')
})

test('says which notes sound, the keys’ over the line’s', (t) => {
  const { machine, engine } = makeMachine()
  t.deepEqual(machine.sounding, [])
  engine.voice.noteOn(36, false)
  engine.solo.noteOn(43, false)
  t.deepEqual(machine.sounding, [36, 43])
  engine.solo.noteOff()
  t.deepEqual(machine.sounding, [36])
  engine.muted = true
  t.deepEqual(machine.sounding, [])
})
