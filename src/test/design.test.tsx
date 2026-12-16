import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import { listSampleSets } from '@gfargo/tsoundkit/sample-sets'
import { createBank } from '../bank.js'
import { fitParts, headerParts, pickerFooter } from '../ui/app.js'
import Knobs from '../ui/knobs.js'
import Picker from '../ui/picker.js'
import { DEFAULT_SOUND } from '../sound.js'
import { makeMachine, sampleFolder, saveToneSet } from './helpers.js'

const strip = (text = '') =>
  text
    .split(String.fromCodePoint(27))
    .map((part, index) =>
      index === 0 ? part : part.slice(part.indexOf('m') + 1)
    )
    .join('')

const headerText = (parts: ReadonlyArray<{ text: string }>) =>
  parts.map((part) => part.text).join('  ')

test('the header leaves whole parts out to fit, never a word cut short', (t) => {
  const { machine } = makeMachine(createBank(), { countIn: 0 })
  machine.toggleClick()
  machine.toggleRecord()
  const parts = headerParts(machine.getState(), 'estimated')
  t.is(
    headerText(fitParts(parts, 200)),
    `tBass  ▶ playing  120 BPM  ● REC  click  swing 50%  releases estimated  sound: ${machine.getState().sound}`
  )
  // The sound player goes first, then even swing, then the release note.
  t.is(
    headerText(fitParts(parts, 72)),
    'tBass  ▶ playing  120 BPM  ● REC  click  swing 50%  releases estimated'
  )
  t.is(
    headerText(fitParts(parts, 60)),
    'tBass  ▶ playing  120 BPM  ● REC  click  releases estimated'
  )
  t.is(
    headerText(fitParts(parts, 44)),
    'tBass  ▶ playing  120 BPM  ● REC  click'
  )
  // The name, play state, tempo and REC always stay.
  t.is(headerText(fitParts(parts, 10)), 'tBass  ▶ playing  120 BPM  ● REC')
  machine.dispose()
})

test('counting in, REC goes before the beats left', (t) => {
  const { machine } = makeMachine(createBank())
  machine.toggleRecord()
  const parts = headerParts(machine.getState(), 'estimated')
  t.regex(headerText(fitParts(parts, 200)), /120 BPM {2}● REC {2}count-in 4/v)
  t.is(headerText(fitParts(parts, 44)), 'tBass  ▶ playing  120 BPM  count-in 4')
  machine.dispose()
})

test('swing off its middle stays longer than the release note', (t) => {
  const { machine } = makeMachine(createBank())
  machine.cycleSwing()
  const parts = headerParts(machine.getState(), 'estimated')
  const fitted = headerText(fitParts(parts, 44))
  t.regex(fitted, /swing \d+%$/v)
  t.false(fitted.includes('releases'))
  machine.dispose()
})

test('one step is a step, not steps', async (t) => {
  const bank = createBank()
  const { machine } = makeMachine(bank)
  while (machine.pattern.length > 1) {
    machine.changeLength(-1)
  }

  t.is(machine.message, 'Pattern length 1 step')
  const { default: App } = await import('../ui/app.js')
  const app = render(<App machine={machine} />)
  t.regex(strip(app.lastFrame()), /4 +1 step$/mv)
  app.unmount()
  machine.dispose()
})

test('the picker keys line shortens in a narrow window', (t) => {
  t.is(
    pickerFooter(78),
    '↑↓ hear a set  Tab pitched/keys  Enter play  Esc close'
  )
  t.is(pickerFooter(44), '↑↓ hear a set  Enter play  Esc close')
})

test('the wave row says where sets are, in a narrow window too', (t) => {
  const wide = render(
    <Knobs sound={DEFAULT_SOUND} filter={0.3} width={78} />
  ).lastFrame()
  t.regex(strip(wide), /sample \(` picks a set\) {3}Shift\+A Default$/mv)
  const narrow = strip(
    render(<Knobs sound={DEFAULT_SOUND} filter={0.3} width={44} />).lastFrame()
  )
  t.regex(narrow, /sample \(`: sets\)$/mv)
  t.false(narrow.includes('…'))
})

test('the picker keeps its title and mode line, and counts a long list', (t) => {
  const directory = sampleFolder()
  saveToneSet(directory, 'a-rather-long-set-name', [45])
  for (const name of ['b1', 'b2', 'b3', 'b4', 'b5']) {
    saveToneSet(directory, name, [45])
  }

  const sets = listSampleSets(directory)
  const frame = strip(
    render(
      <Picker
        picker={{
          sets,
          index: 2,
          mode: 'keys',
          directory,
          problems: { b5: 'it is silent' },
        }}
        inUse={{ name: 'b5' }}
        width={60}
        height={5}
      />
    ).lastFrame()
  )
  const lines = frame.split('\n')
  t.is(lines[0], `Sample sets  3 of ${sets.length}`)
  t.regex(
    lines[1]!,
    /^Play as {2}pitched {2}keys {3}each note plays its own slice/v
  )
  t.is(lines.length, 5)
  t.regex(frame, /› \S+\s+instrument, 1 slice, at A2$/mv)
})

test('the picker says where it looked when there are no sets', (t) => {
  const directory = sampleFolder()
  const frame = strip(
    render(
      <Picker
        picker={{
          sets: [],
          index: 0,
          mode: 'pitched',
          directory,
          problems: {},
        }}
        inUse={undefined}
        width={200}
        height={10}
      />
    ).lastFrame()
  )
  t.regex(frame, /^Sample sets$/mv)
  t.true(frame.includes(`No sample sets saved in ${directory} yet.`))
  t.regex(frame, /tSampler/v)
})
