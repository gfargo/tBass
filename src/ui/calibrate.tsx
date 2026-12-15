import process from 'node:process'
import { render, useApp, useInput } from 'ink'
import React, { useEffect, useReducer, useRef, useState } from 'react'
import {
  LatencyCheck,
  type LatencyMeasurement,
} from '@gfargo/tsoundkit/calibrate'
import { Box, Text } from '@gfargo/tsoundkit/ink'
import { KITTY_KEYBOARD, normalizeKey, splitKeys } from '@gfargo/tsoundkit/keys'
import { updateSettings } from '@gfargo/tsoundkit/settings'
import {
  ClickTrack,
  describeLatency,
  problemLines,
  streamClock,
} from '../calibrate.js'
import { openOutput, SAMPLE_RATE, type OpenOutputOptions } from '../output.js'
import { COLORS } from './theme.js'

/**
How a latency check ended: play on, with the latency measured when there
is one, or quit.
*/
export type CalibrationOutcome =
  { readonly quit: false; readonly latency?: number } | { readonly quit: true }

/**
How saving the latency went: why it couldn't be saved, or a note to show
beside it.
*/
export type SaveOutcome = {
  readonly problem?: string
  readonly note?: string
}

export type CalibrateProps = {
  /**
  Start a check: its clicks begin a moment later. Undefined when there's no
  sound output to measure.
  */
  readonly start: (() => LatencyCheck) | undefined
  /**
  Why there's no sound output.
  */
  readonly unavailable?: string
  /**
  The settings file the latency is saved to.
  */
  readonly file: string
  readonly save: (latency: number) => SaveOutcome | undefined
  readonly onFinish: (outcome: CalibrationOutcome) => void
  /**
  How often the screen redraws while the clicks play, in milliseconds.
  */
  readonly tick?: number
}

/**
The clicks as dots, a bar at a time: `●` for one heard, `○` for one to
come.
*/
export const clickDots = (
  total: number,
  played: number,
  beatsPerBar = 4
): string => {
  const bars: string[] = []
  for (let start = 0; start < total; start += beatsPerBar) {
    let bar = ''
    for (
      let index = start;
      index < Math.min(total, start + beatsPerBar);
      index++
    ) {
      bar += index < played ? '●' : '○'
    }

    bars.push(bar)
  }

  return bars.join(' ')
}

/**
The latency check before the main screen (`--calibrate`): a bar of clicks
to find the beat, then three to tap Space along to. The typical gap between
a click and its tap is saved as the latency setting.
*/
export function Calibrate({
  start,
  unavailable,
  file,
  save,
  onFinish,
  tick = 50,
}: CalibrateProps) {
  const { exit } = useApp()
  const [check, setCheck] = useState(() => start?.())
  const [finished, setFinished] = useState<
    | {
        readonly result: LatencyMeasurement
        readonly saved: SaveOutcome | undefined
      }
    | undefined
  >()
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  // Read when the check ends, so a new function each render doesn't restart
  // the timer.
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })

  useEffect(() => {
    if (check === undefined || finished !== undefined) {
      return
    }

    const timer = setInterval(() => {
      if (!check.done) {
        redraw()
        return
      }

      // Once: another tick can come before the screen has moved on.
      clearInterval(timer)
      const result = check.result()
      setFinished({
        result,
        saved: result.ok ? saveRef.current(result.latency) : undefined,
      })
    }, tick)
    return () => {
      clearInterval(timer)
    }
  }, [check, finished, tick])

  const finish = (outcome: CalibrationOutcome) => {
    onFinish(outcome)
    exit()
  }

  useInput((input, key) => {
    // Two taps that reach the app in one read still count as two.
    for (const [each, flags] of splitKeys(input, key)) {
      const press = normalizeKey(each, flags)
      if (press.type === 'release' || press.type === 'repeat') {
        continue
      }

      if (press.ctrl && press.char === 'c') {
        finish({ quit: true })
        return
      }

      if (check !== undefined && finished === undefined) {
        if (press.name === 'space') {
          check.tap()
          redraw()
        } else if (press.name === 'escape') {
          finish({ quit: false })
          return
        }

        continue
      }

      if (press.name === 'return' || press.name === 'escape') {
        finish({
          quit: false,
          latency: finished?.result.ok ? finished.result.latency : undefined,
        })
        return
      }

      if (start === undefined || press.char !== 'r') {
        continue
      }

      setFinished(undefined)
      setCheck(start())
    }
  })

  let body: React.ReactNode
  let keys: string
  if (check === undefined) {
    body = (
      <>
        <Text wrap="wrap">
          There&apos;s no sound output to measure, so nothing was saved.
        </Text>
        {unavailable === undefined ? null : (
          <Text dimColor wrap="wrap">
            {unavailable}
          </Text>
        )}
      </>
    )
    keys = 'Enter plays  Ctrl+C quits'
  } else if (finished === undefined) {
    const counting = check.phase === 'listen'
    body = (
      <>
        <Text wrap="wrap">Tap Space on each click you hear.</Text>
        <Text dimColor wrap="wrap">
          The first bar counts you in; the next three count.
        </Text>
        <Text> </Text>
        <Text wrap="truncate-end">
          <Text color={COLORS.brand}>
            {clickDots(check.clicks.length, check.played)}
          </Text>
          <Text dimColor>{counting ? '  count-in' : '  tap along'}</Text>
        </Text>
        <Text>
          Taps: <Text bold>{check.tapCount}</Text>
        </Text>
      </>
    )
    keys = 'Space taps  Esc skips  Ctrl+C quits'
  } else if (finished.result.ok) {
    const { latency, taps, spread } = finished.result
    body = (
      <>
        <Text bold wrap="wrap">
          Your sound plays {describeLatency(latency)} late.
        </Text>
        <Text wrap="wrap">
          From {taps} taps, most within {describeLatency(spread)} of each other.
        </Text>
        {finished.saved?.problem === undefined ? (
          <Text dimColor wrap="wrap">
            Saved as the latency in {file}
          </Text>
        ) : (
          <Text color={COLORS.accent} wrap="wrap">
            Couldn&apos;t save it: {finished.saved.problem}. tBass uses it until
            you quit.
          </Text>
        )}
        {finished.saved?.note === undefined ? null : (
          <Text color={COLORS.accent} wrap="wrap">
            {finished.saved.note}
          </Text>
        )}
      </>
    )
    keys = 'Enter plays  R measures again  Ctrl+C quits'
  } else {
    body = (
      <>
        {problemLines(finished.result.problem).map((line, index) => (
          <Text
            key={line}
            bold={index === 0}
            color={index === 0 ? COLORS.accent : undefined}
            wrap="wrap"
          >
            {line}
          </Text>
        ))}
        <Text dimColor>Nothing was saved.</Text>
      </>
    )
    keys = 'R tries again  Enter plays without it  Ctrl+C quits'
  }

  return (
    <Box flexDirection="column" paddingX={1}>
      <Text wrap="truncate-end">
        <Text bold color={COLORS.brand}>
          tBass
        </Text>
        <Text> latency check</Text>
        <Text dimColor>{`  ${check?.tempo ?? 90} BPM`}</Text>
      </Text>
      <Text> </Text>
      {body}
      <Text> </Text>
      <Text dimColor wrap="truncate-end">
        {keys}
      </Text>
    </Box>
  )
}

/**
Keep a measured latency in the settings file, and say how that went.
*/
export const saveLatency = (
  file: string,
  latency: number
): SaveOutcome | undefined => {
  try {
    const backup = updateSettings(file, { latency })
    return backup === undefined
      ? undefined
      : {
          note: `The file had a mistake in it, so the old one is kept as ${backup}`,
        }
  } catch (error) {
    return { problem: (error as Error).message }
  }
}

/**
Run a latency check before the main screen, on an output of its own that
plays only the clicks. Saves the latency to `file` when it measures one.
*/
export const calibrateLatency = async (
  file: string,
  outputOptions: OpenOutputOptions
): Promise<CalibrationOutcome> => {
  const track = new ClickTrack(SAMPLE_RATE)
  const { output, problems } = await openOutput(track, outputOptions)
  const clock =
    output.kind === 'stream' ? streamClock(output.stream, track) : undefined
  let outcome: CalibrationOutcome = { quit: false }
  // Raw mode before Ink starts keeps the terminal's answer to its
  // key-release question off the screen.
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(true)
  }

  const app = render(
    <Calibrate
      start={clock === undefined ? undefined : () => new LatencyCheck(clock)}
      unavailable={problems.length === 0 ? undefined : problems.join('; ')}
      file={file}
      save={(latency) => saveLatency(file, latency)}
      onFinish={(finished) => {
        outcome = finished
      }}
    />,
    {
      alternateScreen: true,
      // Ctrl+C quits tBass here, not just this screen.
      exitOnCtrlC: false,
      kittyKeyboard: KITTY_KEYBOARD,
    }
  )
  try {
    await app.waitUntilExit()
  } finally {
    output.close()
  }

  return outcome
}
