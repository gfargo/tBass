import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'ava'
import { runCli } from '@gfargo/tsoundkit/testing'
import { createBank, serializeBank } from '../bank.js'

const bin = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'bin.js'
)

const run = (folder: string, ...words: string[]) => {
  const { code, stdout, stderr } = runCli(
    bin,
    [...words, '--bank', path.join(folder, 'bank.json')],
    { cwd: folder }
  )
  return { status: code, stdout, stderr }
}

const folderWith = (song: number[]) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tbass-song-'))
  fs.writeFileSync(
    path.join(folder, 'bank.json'),
    serializeBank({ ...createBank(), song })
  )
  return folder
}

test('tbass export --song writes the song', (t) => {
  const folder = folderWith([0, 0, 1])
  const result = run(folder, 'export', 'song.mid', '--song')
  t.is(result.status, 0, result.stderr)
  t.regex(result.stdout, /Wrote the song \(1 1 2\) to .*song\.mid/v)
  t.true(fs.existsSync(path.join(folder, 'song.mid')))
})

test('export --song with an empty song says how to fill it', (t) => {
  const folder = folderWith([])
  const empty = run(folder, 'export', 'song.wav', '--song')
  t.not(empty.status, 0)
  t.regex(empty.stderr, /The song is empty\. Add patterns to it with 6 /v)
})
