import test from 'ava'
import { appsNews } from '../sync.js'

test('who joined or left', (t) => {
  t.is(appsNews(['tbass'], ['tbass', 'tdrums']), 'tdrums joined in time')
  t.is(appsNews(['tbass', 'tdrums'], ['tbass']), 'tdrums left')
  t.is(appsNews(['tbass'], ['tbass']), undefined)
})
