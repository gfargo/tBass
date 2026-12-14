import test from 'ava'
import { appsNews, syncStatus } from '../sync.js'

test('the sync status reads as in tPiano and tDrums', (t) => {
  t.is(
    syncStatus({ role: 'leader', apps: ['tbass'] })[0],
    'Sync: leading, no other apps yet'
  )
  t.is(
    syncStatus({ role: 'leader', apps: ['tbass', 'tdrums'] })[0],
    'Sync: leading (tdrums)'
  )
  t.is(
    syncStatus({ role: 'follower', apps: ['tpiano', 'tbass'] })[0],
    'Sync: following tpiano'
  )
  t.is(syncStatus({ role: 'follower', apps: [] })[0], 'Sync: following')
  t.deepEqual(syncStatus({ role: 'leader', apps: [] }, false), [
    'Sync: out of time',
    'Sync: off',
  ])
  // Shorter ones for less room.
  t.true(
    syncStatus({ role: 'leader', apps: ['tbass'] }).every((text) =>
      text.startsWith('Sync: ')
    )
  )
})

test('who joined or left', (t) => {
  t.is(appsNews(['tbass'], ['tbass', 'tdrums']), 'tdrums joined in time')
  t.is(appsNews(['tbass', 'tdrums'], ['tbass']), 'tdrums left')
  t.is(appsNews(['tbass'], ['tbass']), undefined)
})
