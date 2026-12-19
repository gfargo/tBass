import type { EventEmitter } from 'node:events'
import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import { appHelp } from '@gfargo/tsoundkit/app-help'
import { HelpScreen, helpFooterText, wrapText } from '@gfargo/tsoundkit/ink'
import { createBank } from '../bank.js'
import App, { MIN_COLUMNS, MIN_ROWS } from '../ui/app.js'
import { HELP, HELP_NOTES, helpSections } from '../ui/help.js'
import { makeMachine } from './helpers.js'

const delay = async (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

const pageDown = '\u{1B}[6~'
const pageUp = '\u{1B}[5~'
const arrowDown = '\u{1B}[B'
const arrowUp = '\u{1B}[A'

const resize = (stdout: EventEmitter, columns: number, rows: number) => {
  Object.defineProperties(stdout, {
    columns: { value: columns, configurable: true },
    rows: { value: rows, configurable: true },
  })
  stdout.emit('resize')
}

/**
The help on its first page, as tBass shows it.
*/
function Help({ width, height }: { width: number; height: number }) {
  const help = appHelp({
    ...HELP,
    sections: helpSections(),
    width,
    height,
    keyRelease: 'estimated',
  })
  return <HelpScreen {...help.screen(0)} />
}

const pagesIn = (frame: string): number =>
  Number(/\b\d+\/(?<pages>\d+)\b/v.exec(frame)?.groups?.['pages'] ?? 1)

test('the help names Ctrl+Y beside Backspace', (t) => {
  const keys = helpSections().flatMap(([, rows]) => rows.map(([key]) => key))
  const backspace = keys.indexOf('Backspace')
  t.not(backspace, -1)
  t.is(keys[backspace + 1], 'Ctrl+Y')
  const help = render(<Help width={100} height={30} />)
  t.regex(help.lastFrame() ?? '', /Ctrl\+Y\s+bring back what was taken back/v)
  help.unmount()
})

test('the help shows its page as "1/3", and the footer names the keys', async (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  resize(app.stdout, MIN_COLUMNS, MIN_ROWS)
  await delay(20)
  app.stdin.write('?')
  await delay(20)
  const frame = app.lastFrame() ?? ''
  const pages = pagesIn(frame)
  t.true(pages > 1)
  t.regex(frame, new RegExp(String.raw`\b1/${pages}\b`, 'v'))
  // The window is 46 wide, so 44 cells inside: the shorter footer.
  t.true(frame.includes(helpFooterText(pages, MIN_COLUMNS - 2)))
  app.unmount()
})

test('↑ ↓ and Page Up / Page Down turn the pages, and act on nothing behind the help', async (t) => {
  const { machine } = makeMachine(createBank())
  const app = render(<App machine={machine} />)
  resize(app.stdout, MIN_COLUMNS, MIN_ROWS)
  await delay(20)
  app.stdin.write('?')
  await delay(20)
  const pages = pagesIn(app.lastFrame() ?? '')
  t.true(pages > 2)
  const { cursor } = machine.getState()
  const { note } = machine.pattern.steps[cursor]!
  app.stdin.write(arrowDown)
  await delay(20)
  t.true(app.lastFrame()?.includes(`2/${pages}`))
  app.stdin.write(pageDown)
  await delay(20)
  t.true(app.lastFrame()?.includes(`3/${pages}`))
  app.stdin.write(arrowUp)
  await delay(20)
  t.true(app.lastFrame()?.includes(`2/${pages}`))
  app.stdin.write(pageUp)
  app.stdin.write(pageUp)
  await delay(20)
  t.true(app.lastFrame()?.includes(`1/${pages}`))
  // The arrows never reached the pattern behind the help.
  t.is(machine.pattern.steps[cursor]!.note, note)
  t.is(machine.getState().cursor, cursor)
  app.unmount()
})

test('the notes show on the last page only', (t) => {
  const help = render(<Help width={44} height={14} />)
  t.false((help.lastFrame() ?? '').includes(HELP_NOTES[1]!.slice(0, 20)))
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

      app.stdin.write(pageDown)
      // eslint-disable-next-line no-await-in-loop -- one page at a time
      await delay(20)
      frame = app.lastFrame() ?? ''
      t.true(frame.includes(`${page + 1}/${pages}`))
    }

    // Labels may wrap, and so may keys wider than their column (in
    // tSoundKit's way); every key shows on some page.
    const { keyWidth } = appHelp({
      ...HELP,
      sections: helpSections(),
      width: columns - 2,
      height: rows - 3,
      keyRelease: 'estimated',
    }).layout
    for (const [, keys] of helpSections()) {
      for (const [key] of keys) {
        for (const part of wrapText(key, keyWidth)) {
          t.true(text.includes(part), key)
        }
      }
    }

    app.unmount()
  })
}
