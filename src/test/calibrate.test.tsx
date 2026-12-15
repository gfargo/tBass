import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import test from 'ava'
import { render } from 'ink-testing-library'
import React from 'react'
import {
  LatencyCheck,
  type LatencyCheckClock,
} from '@gfargo/tsoundkit/calibrate'
import {
  ClickTrack,
  describeLatency,
  problemLines,
  resultHeadline,
  streamClock,
} from '../calibrate.js'
import { CHANNELS } from '../engine/engine.js'
import {
  Calibrate,
  clickDots,
  saveLatency,
  type CalibrationOutcome,
} from '../ui/calibrate.js'

const delay = async (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/**
The frame once it matches `pattern`, waiting up to two seconds for the
check's timer to come round.
*/
const frameMatching = async (
  frame: () => string | undefined,
  pattern: RegExp
): Promise<string> => {
  for (let tries = 0; tries < 100; tries++) {
    if (pattern.test(frame() ?? '')) {
      break
    }

    // eslint-disable-next-line no-await-in-loop
    await delay(20)
  }

  return frame() ?? ''
}

/**
A clock the test moves by hand, keeping the clicks it was sent.
*/
const fakeClock = () => {
  const clock = {
    time: 0,
    clicks: [] as Array<[number, boolean]>,
    now: () => clock.time,
    click(time: number, accent: boolean) {
      clock.clicks.push([time, accent])
    },
  }
  return clock satisfies LatencyCheckClock
}

test('the click track plays each click on its frame, louder on the bar', (t) => {
  const track = new ClickTrack(8000)
  track.schedule(100, true)
  track.schedule(1000, false)
  const audio = track.render(2000)
  t.is(audio.length, 2000 * CHANNELS)
  const peak = (from: number, to: number) => {
    let most = 0
    for (let frame = from; frame < to; frame++) {
      most = Math.max(most, Math.abs(audio[frame * CHANNELS]!))
    }

    return most
  }

  t.is(peak(0, 100), 0)
  t.true(peak(100, 400) > 0.1)
  t.true(peak(1000, 1300) > 0.1)
  t.is(audio[100 * CHANNELS + 5], audio[100 * CHANNELS + 4])
  t.is(track.frame, 2000)
})

test('a click across two blocks rings on into the second', (t) => {
  const track = new ClickTrack(8000)
  track.schedule(90, false)
  track.render(100)
  const second = track.render(100)
  t.true(second.some((value) => value !== 0))
  t.false(
    track
      .render(4000)
      .slice(1000)
      .some((value) => value !== 0)
  )
})

test('the stream clock leaves out the time sound spends in tBass', (t) => {
  const track = new ClickTrack(8000)
  const clock = streamClock(
    { sampleRate: 8000, renderDelay: 80, now: () => 2 },
    track
  )
  t.is(clock.now(), 1.99)
  clock.click(0.5, true)
  const audio = track.render(8000)
  t.is(audio[3999 * CHANNELS], 0)
  t.not(audio[4001 * CHANNELS], 0)
})

test('a measurement reads in short sentences', (t) => {
  t.is(describeLatency(0.0624), '62 ms')
  t.deepEqual(
    problemLines('Only 0 taps landed near a click; tap along to at least 8'),
    ['No taps landed near a click.', 'Tap along to at least 8 clicks.']
  )
  t.deepEqual(
    problemLines('Only 1 taps landed near a click; tap along to at least 8'),
    ['Only 1 tap landed near a click.', 'Tap along to at least 8 clicks.']
  )
  t.is(
    resultHeadline({ ok: true, latency: 0.081, taps: 12, spread: 0.002 }),
    'Your sound plays 81 ms late.'
  )
})

test('the dots show the clicks heard, a bar at a time', (t) => {
  t.is(clickDots(16, 0), '○○○○ ○○○○ ○○○○ ○○○○')
  t.is(clickDots(16, 6), '●●●● ●●○○ ○○○○ ○○○○')
  t.is(clickDots(6, 6), '●●●● ●●')
})

test('tapping along saves the latency and plays on with it', async (t) => {
  const clock = fakeClock()
  const saved: number[] = []
  let outcome: CalibrationOutcome | undefined
  const app = render(
    <Calibrate
      start={() => new LatencyCheck(clock)}
      file="/config/settings.json"
      tick={5}
      save={(latency) => {
        saved.push(latency)
        return undefined
      }}
      onFinish={(finished) => {
        outcome = finished
      }}
    />
  )
  const frame = () => app.lastFrame() ?? ''
  t.regex(frame(), /Tap Space on each click you hear/v)
  t.regex(frame(), /count-in/v)
  t.is(clock.clicks.length, 16)
  t.true(clock.clicks[0]![1])
  t.false(clock.clicks[1]![1])

  // Tap 50 ms after each click that counts.
  for (const [time] of clock.clicks.slice(4)) {
    clock.time = time + 0.05
    app.stdin.write(' ')
    // eslint-disable-next-line no-await-in-loop
    await delay(10)
  }

  t.regex(frame(), /Taps: 12/v)
  t.regex(frame(), /tap along/v)
  clock.time += 1
  await frameMatching(frame, /plays \d+ ms late/v)
  t.regex(frame(), /Your sound plays 50 ms late/v)
  t.regex(frame(), /Saved as the latency in \/config\/settings\.json/v)
  t.deepEqual(saved, [0.05])
  app.stdin.write('\r')
  await delay(10)
  t.deepEqual(outcome, { quit: false, latency: 0.05 })
  app.unmount()
})

test('too few taps save nothing, and R tries again', async (t) => {
  const clock = fakeClock()
  let starts = 0
  const saved: number[] = []
  const app = render(
    <Calibrate
      start={() => {
        starts++
        return new LatencyCheck(clock)
      }}
      file="settings.json"
      tick={5}
      save={(latency) => {
        saved.push(latency)
        return undefined
      }}
      onFinish={() => undefined}
    />
  )
  clock.time = 100
  const frame = await frameMatching(app.lastFrame, /Nothing was saved/v)
  t.regex(frame, /No taps landed near a click/v)
  t.regex(frame, /Nothing was saved/v)
  t.regex(frame, /R tries again {2}Enter plays without it/v)
  t.deepEqual(saved, [])
  app.stdin.write('r')
  await delay(10)
  t.is(starts, 2)
  t.regex(app.lastFrame() ?? '', /Taps: 0/v)
  app.unmount()
})

test('a latency that could not be saved is still used', async (t) => {
  const clock = fakeClock()
  const app = render(
    <Calibrate
      start={() => new LatencyCheck(clock)}
      file="settings.json"
      tick={5}
      save={() => ({ problem: 'the disk is full' })}
      onFinish={() => undefined}
    />
  )
  for (const [time] of clock.clicks.slice(4)) {
    clock.time = time + 0.02
    app.stdin.write(' ')
    // eslint-disable-next-line no-await-in-loop
    await delay(5)
  }

  clock.time += 1
  await frameMatching(app.lastFrame, /Couldn't save it/v)
  t.regex(
    (app.lastFrame() ?? '').replaceAll('\n', ' '),
    /Couldn't save it: the disk is full\. tBass uses it +until you quit/v
  )
  app.unmount()
})

test('Esc skips the check, and Ctrl+C quits tBass', async (t) => {
  const outcomes: CalibrationOutcome[] = []
  for (const key of ['\u{1B}', '\u{3}']) {
    const app = render(
      <Calibrate
        start={() => new LatencyCheck(fakeClock())}
        file="settings.json"
        save={() => undefined}
        onFinish={(finished) => {
          outcomes.push(finished)
        }}
      />
    )
    app.stdin.write(key)
    // eslint-disable-next-line no-await-in-loop
    await delay(20)
    app.unmount()
  }

  t.deepEqual(outcomes, [{ quit: false }, { quit: true }])
})

test('with no sound output it says so and plays on', async (t) => {
  let outcome: CalibrationOutcome | undefined
  const app = render(
    <Calibrate
      start={undefined}
      unavailable="Couldn't find pacat"
      file="settings.json"
      save={() => undefined}
      onFinish={(finished) => {
        outcome = finished
      }}
    />
  )
  t.regex(app.lastFrame() ?? '', /no sound output to measure/v)
  t.regex(app.lastFrame() ?? '', /Couldn't find pacat/v)
  app.stdin.write('\r')
  await delay(10)
  t.deepEqual(outcome, { quit: false, latency: undefined })
  app.unmount()
})

test('saving the latency keeps the rest of the settings file', (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tbass-settings-'))
  const file = path.join(folder, 'settings.json')
  fs.writeFileSync(file, '{"output": "sox", "latency": 0.2}\n')
  t.is(saveLatency(file, 0.062), undefined)
  t.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
    output: 'sox',
    latency: 0.062,
  })
  fs.writeFileSync(file, '{"output": ')
  t.regex(saveLatency(file, 0.07)?.note ?? '', /old one is kept as .+\.bak/v)
  t.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { latency: 0.07 })
})

test('--calibrate is for playing, not for export', (t) => {
  const bin = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    'bin.js'
  )
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tbass-calibrate-'))
  const run = spawnSync(
    process.execPath,
    [bin, 'export', path.join(folder, 'line.wav'), '--calibrate'],
    { encoding: 'utf8' }
  )
  t.is(run.status, 1)
  t.regex(run.stderr, /--calibrate goes with playing: tbass --calibrate/v)
  t.false(fs.existsSync(path.join(folder, 'line.wav')))
})
