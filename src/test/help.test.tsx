import type { EventEmitter } from 'node:events'
import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import { createBank } from '../bank.js'
import App, { MIN_COLUMNS, MIN_ROWS } from '../ui/app.js'
import Help, { HELP_PAGE_KEYS, HELP_SECTIONS } from '../ui/help.js'
import { makeMachine } from './helpers.js'

const delay = async (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

const pageDown = '\u{1B}[6~'
const pageUp = '\u{1B}[5~'
const arrowDown = '\u{1B}[B'

const resize = (stdout: EventEmitter, columns: number, rows: number) => {
  Object.defineProperties(stdout, {
    columns: { value: columns, configurable: true },
    rows: { value: rows, configurable: true },
  })
  stdout.emit('resize')
}

const pagesIn = (frame: string): number =>
  Number(/page \d+ of (?<pages>\d+)/v.exec(frame)?.groups?.['pages'] ?? 1)

test('the help names Ctrl+Y beside Backspace', (t) => {
  const keys = HELP_SECTIONS.flatMap(([, rows]) => rows.map(([key]) => key))
  const backspace = keys.indexOf('Backspace')
  t.not(backspace, -1)
  t.is(keys[backspace + 1], 'Ctrl+Y')
  const help = render(<Help width={100} height={30} mode="estimated" />)
  t.regex(help.lastFrame() ?? '', /Ctrl\+Y\s+bring back what was taken back/v)
  help.unmount()
})

test('the page line names Page Up and Page Down', (t) => {
  t.deepEqual(HELP_PAGE_KEYS, ['PgUp', 'PgDn'])
  const help = render(<Help width={44} height={14} mode="estimated" />)
  const frame = help.lastFrame() ?? ''
  t.regex(frame, /PgDn more below \(page 1 of \d+\)/v)
  // The page line names the keys, not arrows (the notes may show arrows).
  const pageLine = frame.split('\n').find((row) => row.includes('PgDn'))!
  t.notRegex(pageLine, /↓/v)
  help.unmount()
})

test('Page Down and Page Up turn the pages; the arrows do not', async (t) => {
  const help = render(<Help width={44} height={14} mode="estimated" />)
  await delay(20)
  const pages = pagesIn(help.lastFrame() ?? '')
  t.true(pages > 2)
  help.stdin.write(arrowDown)
  await delay(20)
  t.regex(help.lastFrame() ?? '', /page 1 of/v)
  help.stdin.write(pageDown)
  await delay(20)
  t.true(
    help
      .lastFrame()
      ?.includes(`PgUp PgDn more above and below (page 2 of ${pages})`)
  )
  help.stdin.write(pageUp)
  await delay(20)
  t.regex(help.lastFrame() ?? '', /page 1 of/v)
  // Page Up on the first page stays there.
  help.stdin.write(pageUp)
  await delay(20)
  t.regex(help.lastFrame() ?? '', /page 1 of/v)
  help.unmount()
})

for (const [columns, rows] of [
  [100, 30],
  [80, 24],
  [60, 20],
  [MIN_COLUMNS, MIN_ROWS],
] as const) {
  test(`every key in the help can be reached at ${columns}x${rows}`, async (t) => {
    const { machine } = makeMachine(createBank())
    const app = render(<App machine={machine} />)
    resize(app.stdout, columns, rows)
    await delay(20)
    app.stdin.write('?')
    await delay(20)
    let frame = app.lastFrame() ?? ''
    const pages = pagesIn(frame)
    let text = ''
    for (let page = 1; ; page++) {
      t.true(frame.split('\n').length <= rows, `page ${page} fits`)
      text += frame
      if (page === pages) {
        break
      }

      t.regex(frame, /PgDn more/v)
      app.stdin.write(pageDown)
      // eslint-disable-next-line no-await-in-loop -- one page at a time
      await delay(20)
      frame = app.lastFrame() ?? ''
      t.true(frame.includes(`page ${page + 1} of ${pages}`))
    }

    // The last page says there's nothing below it.
    t.false(frame.includes('more below'))
    // Labels may wrap; every key shows whole on some page.
    for (const [, keys] of HELP_SECTIONS) {
      for (const [key] of keys) {
        t.true(text.includes(key), key)
      }
    }

    app.unmount()
  })
}
