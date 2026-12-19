import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import { applyKeysSetting, helpRows } from '@gfargo/tsoundkit/keymap'
import { createBank } from '../bank.js'
import { readSettings } from '../settings.js'
import App, { emptyText, helpFooter, pickerFooter } from '../ui/app.js'
import { helpSections } from '../ui/help.js'
import { APP_KEYS, KEYS } from '../ui/keys.js'
import { makeMachine } from './helpers.js'

// Ava runs each test file in a process of its own, so moving keys here
// leaves the other files with the defaults.

const strip = (text = '') =>
  text
    .split(String.fromCodePoint(27))
    .map((part, index) =>
      index === 0 ? part : part.slice(part.indexOf('m') + 1)
    )
    .join('')

const settingsFile = (values: Record<string, unknown>): string => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tbass-keys-'))
  const file = path.join(folder, 'settings.json')
  fs.writeFileSync(file, JSON.stringify(values))
  return file
}

const apply = (keys: Record<string, unknown>) =>
  applyKeysSetting(KEYS, keys, { own: APP_KEYS, app: 'tBass', source: 'x' })

test.serial(
  'a clash is refused with a startup problem, and the key stays',
  (t) => {
    // Z plays a note and R turns the resonance.
    for (const key of ['z', 'r']) {
      const problems = apply({ record: key })
      t.is(problems.length, 1)
      t.regex(problems[0]!, /record can't be on/v)
      t.is(helpRows(KEYS).find((row) => row.action === 'record')?.keys, 'Enter')
    }

    // Ctrl+C and Ctrl+Z can't be taken, and an action tBass lacks can't be set.
    t.is(apply({ record: 'Ctrl+C' }).length, 1)
    t.is(apply({ quantize: 'g' }).length, 1)
    t.is(apply({ record: 'F5' }).length, 1)
  }
)

test.serial(
  'a settings file with a bad keys value is skipped with a notice',
  (t) => {
    const file = settingsFile({ keys: { record: 7 } })
    const { values, problems } = readSettings(file)
    t.is(values.keys, undefined)
    t.is(problems.length, 1)
    t.regex(problems[0]!, /"keys" in .*, so it was skipped$/v)
  }
)

test.serial(
  'playerBuffer is read from the settings, and out of range is skipped',
  (t) => {
    t.is(readSettings(settingsFile({ playerBuffer: 3 })).values.playerBuffer, 3)
    const { values, problems } = readSettings(settingsFile({ playerBuffer: 9 }))
    t.is(values.playerBuffer, undefined)
    t.regex(problems[0]!, /"playerBuffer" in .*, so it was skipped$/v)
  }
)

test.serial('a player setting warns, as tBass plays no files', (t) => {
  const { problems } = readSettings(settingsFile({ player: 'afplay' }))
  t.is(problems.length, 1)
  t.regex(problems[0]!, /"player".*no effect in tBass/v)
})

test.serial(
  'a bound key shows in the footers, the help and the messages',
  async (t) => {
    const file = settingsFile({
      keys: {
        record: 'Ctrl+R',
        playStop: ['k', 'Space'],
        takeBackNote: 'Delete',
      },
    })
    const { values, problems } = readSettings(file)
    t.deepEqual(problems, [])
    t.deepEqual(apply(values.keys!), [])

    t.is(
      helpFooter(undefined, 98),
      'ZSXDC… notes  ←→↑↓ edit  . step  K play  Ctrl+R rec  ? help'
    )
    t.true(pickerFooter(60).includes('Esc close'))
    t.regex(emptyText(100), /Ctrl\+R to record/v)

    const rows = helpSections().flatMap(([, section]) => section)
    t.deepEqual(
      rows.find(([, what]) => what.startsWith('record')),
      ['Ctrl+R', 'record (counts in from a stop)']
    )
    t.is(rows.find(([, what]) => what === 'play / stop')?.[0], 'K, Space')

    // The screen shows them too, and the machine's messages name the key.
    const { machine } = makeMachine(createBank())
    const app = render(<App machine={machine} />)
    await new Promise((resolve) => {
      setTimeout(resolve, 20)
    })
    t.regex(strip(app.lastFrame()), /K play {2}Ctrl\+R rec/v)
    machine.play()
    machine.toggleStepEntry()
    await new Promise((resolve) => {
      setTimeout(resolve, 20)
    })
    t.regex(strip(app.lastFrame()), /K stops the line/v)
    app.unmount()
  }
)
