import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import test from 'ava'
import { createBank, serializeBank } from '../bank.js'

const BIN = fileURLToPath(new URL('../bin.js', import.meta.url))

/**
A config folder with a bank, a song and, if given, an exportFolder setting,
and an empty folder to run from.
*/
const setup = (settings: Record<string, unknown> = {}) => {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'tbass-export-'))
  const root = fs.realpathSync(made)
  const config = path.join(root, 'config')
  const cwd = path.join(root, 'cwd')
  fs.mkdirSync(path.join(config, 'tbass'), { recursive: true })
  fs.mkdirSync(cwd)
  fs.writeFileSync(
    path.join(config, 'tbass', 'patterns.json'),
    serializeBank({ ...createBank(), song: [0, 1] })
  )
  fs.writeFileSync(
    path.join(config, 'tbass', 'settings.json'),
    JSON.stringify(settings)
  )
  const environment = Object.fromEntries([
    ...Object.entries(process.env),
    ['TSOUNDKIT_CONFIG_DIR', config],
  ])
  const run = (...words: string[]) =>
    spawnSync(process.execPath, [BIN, 'export', ...words], {
      cwd,
      encoding: 'utf8',
      env: environment,
    })
  return { root, cwd, run }
}

test('export with no name saves in the exportFolder, made if missing', (t) => {
  const { root, cwd, run } = setup({ exportFolder: 'made/here' })
  const result = run()
  t.is(result.status, 0, result.stderr)
  // A relative exportFolder is relative to the settings file.
  const folder = path.join(root, 'config', 'tbass', 'made', 'here')
  const files = fs.readdirSync(folder)
  t.is(files.length, 1)
  t.regex(files[0]!, /^tbass-pattern-1-.+\.wav$/v)
  t.deepEqual(fs.readdirSync(cwd), [])
})

test('export --song with no name saves in the exportFolder too', (t) => {
  const { root, cwd, run } = setup({ exportFolder: 'songs' })
  const result = run('--song')
  t.is(result.status, 0, result.stderr)
  const files = fs.readdirSync(path.join(root, 'config', 'tbass', 'songs'))
  t.is(files.length, 1)
  t.regex(files[0]!, /^tbass-song-.+\.wav$/v)
  t.deepEqual(fs.readdirSync(cwd), [])
})

test('export with no name and no exportFolder saves in the current folder', (t) => {
  const { cwd, run } = setup()
  const result = run()
  t.is(result.status, 0, result.stderr)
  t.regex(fs.readdirSync(cwd)[0]!, /^tbass-pattern-1-.+\.wav$/v)
})

test('export with a name saves where it names, not in the exportFolder', (t) => {
  const unused = path.join(os.tmpdir(), 'tbass-elsewhere-unused')
  const { root, cwd, run } = setup({ exportFolder: unused })
  const result = run('mine.wav')
  t.is(result.status, 0, result.stderr)
  t.deepEqual(fs.readdirSync(cwd), ['mine.wav'])
  t.false(fs.existsSync(unused))
  const target = path.join(root, 'elsewhere.mid')
  const absolute = run(target)
  t.is(absolute.status, 0, absolute.stderr)
  t.true(fs.existsSync(target))
})
