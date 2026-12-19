import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import test from 'ava'
import { CONFIG_DIR_VARIABLE } from '@gfargo/tsoundkit/settings'
import { MAX_UNDO_STEPS } from '@gfargo/tsoundkit/undo'

const bin = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'bin.js'
)

/**
Start tBass to export with `words`, in a folder of its own, and give back
what it wrote to stderr.
*/
const errorFor = (...words: string[]): string => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tbass-flags-'))
  const result = spawnSync(
    process.execPath,
    [bin, 'export', 'out.wav', ...words, '--bank', 'bank.json'],
    {
      cwd: folder,
      encoding: 'utf8',
      env: { ...process.env, [CONFIG_DIR_VARIABLE]: folder },
    }
  )
  return result.stderr.trim()
}

test('a flag that cannot be used says what it must be', (t) => {
  t.is(
    errorFor('--latency', '3'),
    '--latency must be a number of seconds from 0 to 2'
  )
  t.is(
    errorFor('--count-in', '5'),
    '--count-in must be a whole number of bars from 0 to 2'
  )
  t.is(
    errorFor('--pattern', '9'),
    '--pattern must be a whole number from 1 to 4'
  )
  t.is(errorFor('--loops', '0'), '--loops must be a whole number from 1 to 64')
  t.is(
    errorFor('--undo', '-1'),
    `--undo must be a whole number from 0 to ${MAX_UNDO_STEPS}`
  )
  t.is(
    errorFor('--tempo', 'fast'),
    '--tempo must be a number of beats per minute'
  )
})

test('--fx sends to tFx unless --no-fx is given', async (t) => {
  const { FLAGS: flags } = await import('../flags.js')
  t.is(flags.fx.type, 'boolean')
  t.true(flags.fx.default)
})

/**
Start tBass with `words` and no terminal, giving back how it ended.
*/
const run = (...words: string[]) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tbass-flags-'))
  const result = spawnSync(process.execPath, [bin, ...words], {
    cwd: folder,
    encoding: 'utf8',
    env: { ...process.env, [CONFIG_DIR_VARIABLE]: folder },
  })
  return { status: result.status, stderr: result.stderr.trim() }
}

test('a flag given twice exits 2 with one line', (t) => {
  const { status, stderr } = run('-t', '1', '-t', '2')
  t.is(status, 2)
  t.is(stderr.split('\n').length, 1)
  t.regex(stderr, /tempo/v)
})

test('an unknown flag exits 2 with one line', (t) => {
  const { status, stderr } = run('--bogus')
  t.is(status, 2)
  t.is(stderr.split('\n').length, 1)
  t.regex(stderr, /--bogus/v)
})

test('with the flags fine but no terminal, it says so and exits 1', (t) => {
  const { status, stderr } = run('--tempo', '100')
  t.is(status, 1)
  t.regex(stderr, /needs an interactive terminal/v)
})
