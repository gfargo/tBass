import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'ava'
import { runCli, temporaryFolder } from '@gfargo/tsoundkit/testing'

// The check itself, its screen and its keys are tSoundKit's
// (`@gfargo/tsoundkit/calibrate`) and tested there.

test('--calibrate is for playing, not for export', (t) => {
  const bin = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'bin.js'
  )
  const folder = temporaryFolder('tbass-calibrate-')
  const run = runCli(bin, [
    'export',
    path.join(folder, 'line.wav'),
    '--calibrate',
  ])
  t.is(run.code, 1)
  t.regex(run.stderr, /--calibrate goes with playing: tbass --calibrate/v)
  t.false(fs.existsSync(path.join(folder, 'line.wav')))
})

test('--help says Enter saves the measured latency and Esc skips', (t) => {
  const bin = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'bin.js'
  )
  const run = runCli(bin, ['--help'])
  t.is(run.code, 0)
  t.regex(
    run.stdout.replaceAll(/\s+/gv, ' '),
    /Enter saves the result as your latency setting, Esc skips/v
  )
})
