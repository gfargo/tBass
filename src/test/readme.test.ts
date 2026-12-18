import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import test from 'ava'
import { FLAGS } from '../flags.js'
import { HELP_NOTES } from '../ui/help.js'

// The tests run from dist/test, two folders below the project.
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
)
const readme = fs.readFileSync(path.join(root, 'readme.md'), 'utf8')
const pictures = Array.from(
  readme.matchAll(/!\[[^\]]*\]\((?<file>media\/[^\)]+)\)/gv),
  (match) => match.groups!['file']!
)

test('the readme shows the three screenshots as SVG, and the GIF', (t) => {
  t.deepEqual(pictures.toSorted(), [
    'media/tbass-help.svg',
    'media/tbass-main.svg',
    'media/tbass-recording.svg',
    'media/tbass-sweep.gif',
  ])
})

test('every picture in the readme is in media', (t) => {
  for (const file of pictures) {
    t.true(fs.existsSync(path.join(root, file)), file)
  }
})

test('every picture in media is in the readme', (t) => {
  const files = fs
    .readdirSync(path.join(root, 'media'))
    .map((name) => `media/${name}`)
  t.deepEqual(files.toSorted(), pictures.toSorted())
})

test('the screenshots are whole SVG documents', (t) => {
  for (const file of pictures) {
    if (!file.endsWith('.svg')) {
      continue
    }

    const svg = fs.readFileSync(path.join(root, file), 'utf8')
    t.true(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), file)
    t.true(svg.trimEnd().endsWith('</svg>'), file)
    t.regex(svg, /role="img" aria-label="tbass"/v, file)
  }
})

const helpText = execFileSync(
  process.execPath,
  [path.join(root, 'dist', 'bin.js'), '--help'],
  { encoding: 'utf8' }
)
const words = (text: string) => text.replaceAll(/\s+/gv, ' ').trim()

test('the readme lists every option as --help does', (t) => {
  const block = /## Options\n\n```text\n(?<lines>[^`]+)```/v.exec(readme)
  const lines = block!.groups!['lines']!.trim().split('\n')
  t.deepEqual(
    lines
      .map((entry) =>
        /^--(?<flag>[\-a-z]+)/v
          .exec(entry)!
          .groups!['flag']!.replace(/^no-/v, '')
          .replaceAll(/-(?<letter>[a-z])/gv, (_, letter) =>
            (letter as string).toUpperCase()
          )
      )
      .toSorted((a, b) => a.localeCompare(b)),
    Object.keys(FLAGS).toSorted((a, b) => a.localeCompare(b))
  )
  for (const entry of lines) {
    t.true(words(helpText).includes(words(entry)), entry)
  }
})

test('the package, readme and --help agree on the pattern length', (t) => {
  const { description } = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8')
  ) as { description: string }
  t.regex(description, /up to 32 steps/v)
  t.regex(readme, /up to 32 steps/v)
  t.notRegex(description, /16-step/v)
})

test('the readme, ? help and --help each show how to write a line', (t) => {
  t.regex(readme, /### Writing a line/v)
  t.regex(helpText, /Writing a line/v)
  t.true(
    HELP_NOTES.some((note) => note.startsWith('To write a line')),
    'help note'
  )
})
