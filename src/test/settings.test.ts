import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'ava'
import { MAX_UNDO_STEPS } from '@gfargo/tsoundkit/undo'
import { temporaryFolder } from '@gfargo/tsoundkit/testing'
import { midiProblem, readSettings, startOptions } from '../settings.js'

/**
A settings file holding `values`, in a folder of its own.
*/
const settingsFile = (values: Record<string, unknown>): string => {
  const folder = temporaryFolder('tbass-settings-')
  const file = path.join(folder, 'settings.json')
  fs.writeFileSync(file, JSON.stringify(values))
  return file
}

test('good settings are read as they are', (t) => {
  const file = settingsFile({
    output: 'none',
    stream: 'pacat --raw --rate={rate}',
    latency: 0.06,
    undo: 50,
  })
  const { values, problems } = readSettings(file)
  t.deepEqual(problems, [])
  t.deepEqual(values, {
    output: 'none',
    stream: 'pacat --raw --rate={rate}',
    latency: 0.06,
    undo: 50,
  })
})

test('a stream command with an unclosed quote is a notice, not a crash', (t) => {
  const file = settingsFile({ stream: 'pacat "--raw' })
  const { values, problems } = readSettings(file)
  t.is(values.stream, undefined)
  t.is(problems.length, 1)
  t.true(problems[0]!.startsWith(`"stream" in ${file}`))
  t.true(problems[0]!.endsWith('so it was skipped'))
  t.is(startOptions(values, {}).stream, undefined)
})

test('a latency out of range is skipped', (t) => {
  for (const latency of [-0.5, 3]) {
    const { values, problems } = readSettings(settingsFile({ latency }))
    t.is(values.latency, undefined)
    t.regex(
      problems[0]!,
      /"latency" in .* must be a number of seconds from 0 to 2, so it was skipped$/v
    )
  }
})

test('an output that tBass has no player for is skipped', (t) => {
  const { values, problems } = readSettings(settingsFile({ output: 'winamp' }))
  t.is(values.output, undefined)
  t.regex(
    problems[0]!,
    /"output" in .* must be one of: .*none, so it was skipped$/v
  )
})

test('an undo budget out of range is skipped', (t) => {
  const file = settingsFile({ undo: -1 })
  const { values, problems } = readSettings(file)
  t.is(values.undo, undefined)
  t.deepEqual(problems, [
    `"undo" in ${file} must be a whole number from 0 to ${MAX_UNDO_STEPS}, so it was skipped`,
  ])
})

test('the export folder can start from home or the settings folder', (t) => {
  const home = readSettings(settingsFile({ exportFolder: '~/Music' }))
  t.is(home.values.exportFolder, path.join(os.homedir(), 'Music'))
  const file = settingsFile({ exportFolder: 'exports' })
  t.is(
    readSettings(file).values.exportFolder,
    path.join(path.dirname(file), 'exports')
  )
  const absolute = path.join(os.tmpdir(), 'tbass-out')
  t.is(
    readSettings(settingsFile({ exportFolder: absolute })).values.exportFolder,
    absolute
  )
})

test('an empty export folder is skipped', (t) => {
  for (const exportFolder of ['', '  ']) {
    const { values, problems } = readSettings(settingsFile({ exportFolder }))
    t.is(values.exportFolder, undefined)
    t.regex(problems[0]!, /"exportFolder" in .* is empty, so it was skipped$/v)
  }
})

test('the count-in is read, and one out of range is skipped', (t) => {
  const none = readSettings(settingsFile({}))
  t.is(startOptions(none.values, {}).countIn, 1)
  const two = readSettings(settingsFile({ countIn: 2 }))
  t.is(startOptions(two.values, {}).countIn, 2)
  t.is(startOptions(two.values, { countIn: 0 }).countIn, 0)
  for (const countIn of [3, -1, 1.5]) {
    const { values, problems } = readSettings(settingsFile({ countIn }))
    t.is(values.countIn, undefined)
    t.regex(
      problems[0]!,
      /"countIn" in .* must be a whole number of bars from 0 to 2, so it was skipped$/v
    )
  }
})

test('midi is auto unless the file or --midi says otherwise', (t) => {
  const none = readSettings(settingsFile({}))
  t.is(startOptions(none.values, {}).midi, 'auto')
  const { values } = readSettings(settingsFile({ midi: 'keystep' }))
  t.is(startOptions(values, {}).midi, 'keystep')
  t.is(startOptions(values, { midi: 'off' }).midi, 'off')
  t.is(midiProblem(undefined), undefined)
  t.is(midiProblem('off'), undefined)
  t.is(midiProblem('auto:keys+knobs'), undefined)
  t.true(midiProblem('auto:strings')?.startsWith('--midi '))
  t.true(midiProblem('')?.startsWith('--midi '))
  const blank = readSettings(settingsFile({ midi: ' ' }))
  t.is(blank.values.midi, undefined)
  t.regex(blank.problems[0]!, /^"midi" in .* so it was skipped$/v)
})

test('the theme is auto, dark or light', (t) => {
  for (const theme of ['auto', 'dark', 'light']) {
    t.is(readSettings(settingsFile({ theme })).values.theme, theme)
  }

  const { values, problems } = readSettings(settingsFile({ theme: 'pink' }))
  t.is(values.theme, undefined)
  t.regex(problems[0]!, /"theme" in .* must be one of: auto, dark, light/v)
})
