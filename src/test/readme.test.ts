import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'ava'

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
