import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'ava'
import {
  createBank,
  line,
  loadBank,
  parseBank,
  PATTERN_SLOTS,
  serializeBank,
  STARTER_PATTERNS,
} from '../bank.js'

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tbass-'))

test('a new bank starts with lines to play and an empty slot', (t) => {
  const bank = createBank()
  t.is(bank.patterns.length, PATTERN_SLOTS)
  t.is(STARTER_PATTERNS.length, PATTERN_SLOTS)
  t.true(
    bank.patterns
      .slice(0, 3)
      .every((pattern) => pattern.steps.some((step) => step.on))
  )
})

test('a bank survives saving and reading back', (t) => {
  const base = createBank()
  const bank = {
    ...base,
    patterns: [...base.patterns.slice(0, 3), line('c1! . a#1~ c2')],
    current: 2,
    tempo: 131.5,
    swing: 0.58,
    sound: { ...createBank().sound, cutoff: 0.71, wave: 'square' as const },
  }
  const back = parseBank(serializeBank(bank))
  t.deepEqual(back, bank)
})

test('a damaged or odd file falls back to defaults where it must', (t) => {
  const back = parseBank(
    JSON.stringify({
      tempo: 'fast',
      swing: 0.9,
      current: 9,
      patterns: [{ steps: 'no' }],
    })
  )
  t.is(back.tempo, 120)
  t.is(back.swing, 0.5)
  t.is(back.current, 0)
  t.throws(() => parseBank('[]'))
  t.throws(() => parseBank(JSON.stringify({ version: 99 })), {
    message: /newer tBass/v,
  })
})

test('a missing file is a new bank', (t) => {
  const loaded = loadBank(path.join(folder(), 'patterns.json'))
  t.true(loaded.isNew)
  t.is(loaded.problem, undefined)
})

test('a file that cannot be read is kept as a .bak copy', (t) => {
  const file = path.join(folder(), 'patterns.json')
  fs.writeFileSync(file, '{ not json')
  const loaded = loadBank(file)
  t.true(loaded.isNew)
  t.regex(loaded.problem ?? '', /patterns\.json\.bak/v)
  t.is(fs.readFileSync(`${file}.bak`, 'utf8'), '{ not json')
  t.not(loaded.keepFile, true)
})

test('the song is saved with the patterns, and odd entries are dropped', (t) => {
  const bank = { ...createBank(), song: [0, 0, 2, 3] }
  t.deepEqual(parseBank(serializeBank(bank)).song, [0, 0, 2, 3])
  t.deepEqual(parseBank(JSON.stringify({ version: 1 })).song, [])
  const odd = parseBank(
    JSON.stringify({ version: 1, song: [1, 'two', 4, -1, 1.5, 3] })
  )
  t.deepEqual(odd.song, [1, 3])
  const long = parseBank(
    JSON.stringify({ version: 1, song: Array.from({ length: 40 }, () => 1) })
  )
  t.is(long.song.length, 32)
})
