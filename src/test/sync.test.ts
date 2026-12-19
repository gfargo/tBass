import test from 'ava'
import type { SyncChange } from '@gfargo/tsoundkit/sync'
import { createBank } from '../bank.js'
import type { SyncPort } from '@gfargo/tsoundkit/sync'
import { SYNC_APP } from '../sync.js'
import { makeMachine } from './helpers.js'

/**
A stand-in for the link to the other apps: a grid, who is on it, and a way
to make the others change something.
*/
const makeLink = (tempo: number, apps: string[] = [SYNC_APP]) => {
  const listeners: Array<(change: SyncChange) => void> = []
  const link = {
    grid: { tempo, beatsPerBar: 4, anchor: 0 },
    role: 'follower' as SyncPort['role'],
    apps,
    now: 10,
    sent: [] as number[],
    setTempo(next: number) {
      link.sent.push(next)
    },
    onChange(listener: (change: SyncChange) => void) {
      listeners.push(listener)
      return () => {
        listeners.splice(listeners.indexOf(listener), 1)
      }
    },
    close() {
      listeners.length = 0
    },
  }
  const hear = (change: SyncChange) => {
    for (const listener of listeners) {
      listener(change)
    }
  }

  return { link: link as SyncPort & typeof link, hear }
}

test('tBass takes the leader tempo and says who changed it', (t) => {
  const { link, hear } = makeLink(100, [SYNC_APP, 'tdrums'])
  const { machine } = makeMachine(createBank(), { sync: link })
  t.is(machine.bank.tempo, 100)
  link.grid = { ...link.grid, tempo: 130 }
  hear({ grid: link.grid, reason: 'tempo', app: 'tdrums' })
  t.is(machine.bank.tempo, 130)
  t.is(machine.syncText(80), 'sync: following tdrums')
  // Taking the tempo doesn't send it back to the others.
  t.deepEqual(link.sent, [])
  machine.setTempo(140)
  t.deepEqual(link.sent, [140])
})

test('a tempo tBass cannot play is a problem until the others come back', (t) => {
  const { link, hear } = makeLink(100, [SYNC_APP, 'tdrums'])
  const { machine } = makeMachine(createBank(), { sync: link })
  link.grid = { ...link.grid, tempo: 300 }
  hear({ grid: link.grid, reason: 'tempo', app: 'tdrums' })
  t.is(machine.syncText(80), 'sync: out of time')
  t.is(machine.bank.tempo, 240)
  link.grid = { ...link.grid, tempo: 120 }
  hear({ grid: link.grid, reason: 'tempo', app: 'tdrums' })
  t.is(machine.syncText(80), 'sync: following tdrums')
  t.is(machine.bank.tempo, 120)
})

test('leading alone says no other apps have joined', (t) => {
  const { link } = makeLink(100)
  link.role = 'leader'
  const { machine } = makeMachine(createBank(), { sync: link })
  t.is(machine.syncText(80), 'sync: leading, no other apps yet')
})
