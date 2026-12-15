import { useApp, useInput, useWindowSize } from 'ink'
import React, {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import { Box, Text } from '@gfargo/tsoundkit/ink'
import { CannotSuspendError, suspendToShell } from '@gfargo/tsoundkit/terminal'
import type { BassMachine, MachineState } from '../machine.js'
import { isEmpty, noteName, type Step } from '../pattern.js'
import { Controls } from './controls.js'
import { SONG_KEYS } from './keys.js'
import Grid, { Contour, LINES_PER_ROW, rowWidth } from './grid.js'
import Help, { helpLayout, type HelpProps } from './help.js'
import Knobs from './knobs.js'
import Picker from './picker.js'
import { COLORS } from './theme.js'

/**
The smallest window the layout fits in.
*/
export const MIN_COLUMNS = 46
export const MIN_ROWS = 20

export type AppProps = {
  readonly machine: BassMachine
  /**
  Write the current pattern to WAV and MIDI files; returns a message, at
  once or when the files are written.
  */
  readonly onExport?: () => string | Promise<string>
  readonly notice?: string
  /**
  How long the start-up notice stays, in seconds. Any key clears it sooner.
  */
  readonly noticeSeconds?: number
}

export default function App({
  machine,
  onExport,
  notice,
  noticeSeconds = 10,
}: AppProps) {
  const state = useSyncExternalStore(machine.subscribe, machine.getState)
  const { exit, suspendTerminal } = useApp()
  const controls = useMemo(
    () =>
      new Controls({
        machine,
        onExport,
        onQuit() {
          exit()
        },
        onSuspend() {
          suspendToShell(suspendTerminal).catch((error: unknown) => {
            machine.say(
              error instanceof CannotSuspendError
                ? `${error.message}: this terminal has no job control`
                : `Couldn't suspend: ${error instanceof Error ? error.message : String(error)}`
            )
          })
        },
      }),
    // The export callback only matters at start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [machine]
  )
  const { showHelp, keyRelease, picker } = useSyncExternalStore(
    controls.subscribe,
    controls.getState
  )
  const { columns, rows } = useWindowSize()

  useEffect(
    () => () => {
      controls.dispose()
    },
    [controls]
  )

  // The start-up notice is for the first moments only: it goes after a
  // while or at the first key.
  const [showNotice, setShowNotice] = useState(notice !== undefined)
  useEffect(() => {
    if (!showNotice) {
      return
    }

    const timer = setTimeout(() => {
      setShowNotice(false)
    }, noticeSeconds * 1000)
    return () => {
      clearTimeout(timer)
    }
  }, [showNotice, noticeSeconds])

  useInput((input, key) => {
    setShowNotice(false)
    controls.handleInput(input, key)
  })

  const width = columns > 0 ? columns : 80
  const height = rows > 0 ? rows : 24
  if (width < MIN_COLUMNS || height < MIN_ROWS) {
    return (
      <Box flexDirection="column">
        <Text bold>tBass needs a bigger window</Text>
        <Text>
          It's {width}×{height}; make it at least {MIN_COLUMNS}×{MIN_ROWS}.
        </Text>
        <Text dimColor>The line keeps playing. Ctrl+C quits.</Text>
      </Box>
    )
  }

  const inner = width - 2
  const { bank } = state
  const pattern = bank.patterns[bank.current]!
  const perRow = rowWidth(16) <= inner ? 16 : 8
  const playhead = state.step
  const layout = screenLayout({
    height,
    length: pattern.length,
    perRow,
    focus: playhead ?? state.cursor,
  })
  const message = showNotice && notice !== undefined ? notice : state.message
  const cursorStep = pattern.steps[state.cursor]!

  const help = {
    width: inner,
    height: height - 3,
    mode: keyRelease,
    syncText: machine.syncText(inner),
  }
  const footer = footerFor(
    showHelp ? 'help' : picker === undefined ? 'main' : 'picker',
    help
  )

  return (
    <Box flexDirection="column" paddingX={1} height={height}>
      <Box flexShrink={0}>
        <Header state={state} inner={inner} keyRelease={keyRelease} />
      </Box>
      {showHelp ? (
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          <Help {...help} />
        </Box>
      ) : picker === undefined ? (
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          <Box marginTop={layout.gaps ? 1 : 0} flexShrink={0}>
            <PatternLine state={state} inner={inner} />
          </Box>
          <Box marginTop={layout.gaps ? 1 : 0} flexShrink={0}>
            <Grid
              pattern={pattern}
              cursor={state.cursor}
              playhead={playhead}
              perRow={perRow}
              first={layout.first}
              count={layout.count}
            />
          </Box>
          <Box flexShrink={0}>
            <Text dimColor wrap="truncate-end">
              {stepText(
                state.cursor,
                cursorStep,
                samplePlays(state, cursorStep.note)
              )}
              {`   keys play ${noteName(state.octave * 12 + 12)}–${noteName(state.octave * 12 + 23)}`}
            </Text>
          </Box>
          {layout.contour ? (
            <Box marginTop={1} flexShrink={0}>
              <Contour pattern={pattern} playhead={playhead} height={3} />
            </Box>
          ) : null}
          <Box marginTop={layout.gaps ? 1 : 0} flexShrink={0}>
            <Knobs
              sound={bank.sound}
              filter={state.filter}
              width={inner}
              sample={state.sample?.name}
            />
          </Box>
        </Box>
      ) : (
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          <Box marginTop={1} flexShrink={0}>
            <Picker
              picker={picker}
              folder={machine.sampleFolder}
              inUse={state.sample}
              width={inner}
              height={height - 6}
            />
          </Box>
        </Box>
      )}
      <Box flexDirection="column" flexShrink={0}>
        <MessageLine
          message={message}
          sync={showHelp ? undefined : state.sync}
        />
        <Text dimColor wrap="truncate-end">
          {footer}
        </Text>
      </Box>
    </Box>
  )
}

function Header({
  state,
  inner,
  keyRelease,
}: {
  readonly state: MachineState
  readonly inner: number
  readonly keyRelease: string
}) {
  const { bank } = state
  const swing = Math.round(bank.swing * 100)
  return (
    <Text wrap="truncate-end">
      <Text bold color={COLORS.brand}>
        tBass
      </Text>
      <Text>{'  '}</Text>
      <Text
        color={state.playing ? COLORS.playhead : undefined}
        bold={state.playing}
      >
        {state.playing ? '▶ playing' : '■ stopped'}
      </Text>
      {state.songMode ? (
        <Text bold color={COLORS.brand}>
          {'  song'}
        </Text>
      ) : null}
      <Text>
        {'  '}
        <Text bold>{Math.round(bank.tempo * 10) / 10}</Text> BPM
      </Text>
      <RecordMark state={state} />
      {state.click ? <Text color={COLORS.accent}>{'  click'}</Text> : null}
      {swing === 50 && inner < 70 ? null : (
        <Text dimColor={swing === 50}>
          {'  '}swing {swing}%
        </Text>
      )}
      {keyRelease === 'estimated' ? (
        <Text dimColor>{'  releases estimated'}</Text>
      ) : null}
      {inner < 76 ? null : (
        <Text dimColor>
          {'  '}sound: {state.sound}
        </Text>
      )}
    </Text>
  )
}

/**
REC in the header, as in tDrums and tBand: dim while armed, red while
recording.
*/
function RecordMark({ state }: { readonly state: MachineState }) {
  if (!state.recording) {
    return null
  }

  return state.playing ? (
    <Text bold color={COLORS.record}>
      {'  ● REC'}
    </Text>
  ) : (
    <Text dimColor>{'  ● REC'}</Text>
  )
}

/**
The keys line at the bottom: the main keys, or with the help open how to
turn its pages (when it has more than one) and close it, as in tPiano, tDrums
and tBand. Exported for tests.
*/
export const helpFooter = (
  helpPages: number | undefined,
  inner: number
): string => {
  if (helpPages !== undefined) {
    return helpPages > 1
      ? 'PgUp PgDn turn pages  ? or Esc closes help'
      : '? or Esc closes help'
  }

  const wide = 'ZSXDC… notes  Space play  Enter rec  QW cutoff  ? help'
  return wide.length <= inner ? wide : 'Space play  Enter rec  ? help'
}

function PatternLine({
  state,
  inner,
}: {
  readonly state: MachineState
  readonly inner: number
}) {
  const { bank } = state
  const pattern = bank.patterns[bank.current]!
  const after = `  ${pattern.length} steps${
    state.queued === undefined ? '' : `  ${state.queued + 1} plays next`
  }`
  const used = 'Pattern '.length + bank.patterns.length * 3 + after.length
  return (
    <Text wrap="truncate-end">
      <Text dimColor>Pattern </Text>
      {bank.patterns.map((slot, index) => {
        const isCurrent = index === bank.current
        const isQueued = index === state.queued
        return (
          <Text
            key={index}
            inverse={isCurrent}
            bold={isCurrent || isQueued || !isEmpty(slot)}
            dimColor={!isCurrent && !isQueued && isEmpty(slot)}
            color={isQueued ? COLORS.playhead : undefined}
            underline={isQueued}
          >
            {` ${index + 1} `}
          </Text>
        )
      })}
      <Text dimColor>{after}</Text>
      <SongStrip
        song={bank.song}
        songMode={state.songMode}
        position={state.playing ? state.songPosition : undefined}
        room={inner - used}
      />
    </Text>
  )
}

/**
Which of a song's `count` patterns fit in `room` places, keeping
`position` (the one playing) in view. Exported for tests.
*/
export const songWindow = (
  count: number,
  position: number | undefined,
  room: number
): { start: number; end: number } => {
  if (count <= room) {
    return { start: 0, end: count }
  }

  const shown = Math.max(1, room)
  const start =
    position === undefined
      ? 0
      : Math.min(Math.max(0, position - Math.floor(shown / 2)), count - shown)
  return { start, end: start + shown }
}

/**
The song after the pattern line: its patterns in order, the one playing
marked in song mode, and how to play it while song mode is off. Left out
when there's no song, or no room for one of its patterns.
*/
function SongStrip({
  song,
  songMode,
  position,
  room,
}: {
  readonly song: readonly number[]
  readonly songMode: boolean
  readonly position: number | undefined
  readonly room: number
}) {
  if (song.length === 0) {
    return null
  }

  const label = '  Song'
  const hint = `  ${SONG_KEYS.play} plays it`

  // Each pattern takes two places, a space and its number, and a cut
  // list takes two more for the … at each end.
  const whole = Math.floor((room - label.length) / 2)
  const fits = whole >= song.length
  const showHint =
    !songMode && fits && room - label.length - song.length * 2 >= hint.length
  const places = fits ? song.length : Math.floor((room - label.length - 4) / 2)
  if (places < 1) {
    return null
  }

  const { start, end } = songWindow(song.length, position, places)
  return (
    <>
      <Text
        bold={songMode}
        color={songMode ? COLORS.brand : undefined}
        dimColor={!songMode}
      >
        {label}
      </Text>
      {start > 0 ? <Text dimColor> …</Text> : null}
      {song.slice(start, end).map((slot, offset) => {
        const playing = start + offset === position
        return (
          <React.Fragment key={start + offset}>
            <Text> </Text>
            <Text inverse={playing} bold={playing} dimColor={!songMode}>
              {slot + 1}
            </Text>
          </React.Fragment>
        )
      })}
      {end < song.length ? <Text dimColor> …</Text> : null}
      {showHint ? <Text dimColor>{hint}</Text> : null}
    </>
  )
}

/**
The latest message, or else how sync stands.
*/
function MessageLine({
  message,
  sync = ' ',
}: {
  readonly message: string | undefined
  readonly sync: string | undefined
}) {
  if (message !== undefined) {
    return (
      <Text wrap="truncate-end" color={COLORS.accent}>
        {message}
      </Text>
    )
  }

  return (
    <Text dimColor wrap="truncate-end">
      {sync}
    </Text>
  )
}

/**
Whether the sound plays `note`: always with saw and square, and with the
sample wave only where its set reaches.
*/
const samplePlays = (state: MachineState, note: number): boolean => {
  const { sample } = state
  return (
    state.bank.sound.wave !== 'sample' ||
    sample === undefined ||
    (note >= sample.lowest && note <= sample.highest)
  )
}

/**
The keys line while the sample set picker is open.
*/
const PICKER_FOOTER = '↑↓ set  ←→ pitched/keys  Enter play  Esc close'

/**
The keys line for what's open: the help's, the picker's or the main keys,
the last two with Ctrl+C where it fits.
*/
const footerFor = (
  view: 'main' | 'help' | 'picker',
  help: HelpProps
): string => {
  const inner = help.width
  if (view === 'help') {
    return helpFooter(helpLayout(help).pages.length, inner)
  }

  const keys = view === 'picker' ? PICKER_FOOTER : helpFooter(undefined, inner)
  return keys.length + 13 <= inner ? `${keys}  Ctrl+C quit` : keys
}

/**
What the step under the cursor holds, in words, and whether the sample
set reaches its note when `plays` is false.
*/
export const stepText = (index: number, step: Step, plays = true): string => {
  if (!step.on) {
    return `step ${index + 1}: rest`
  }

  if (!plays) {
    return `${stepText(index, step)} (the sample set doesn't reach it)`
  }

  const marks = [step.accent ? 'accent' : '', step.slide ? 'slide' : '']
    .filter(Boolean)
    .join(', ')
  return `step ${index + 1}: ${noteName(step.note)}${marks === '' ? '' : `, ${marks}`}`
}

/**
What fits in `height` rows: blank lines between the parts, the line's
contour, and which steps of the grid show. When not every row of steps
fits, the rows around `focus` (the step playing, or else the cursor) show.
Exported for tests.
*/
export const screenLayout = ({
  height,
  length,
  perRow,
  focus,
}: {
  readonly height: number
  readonly length: number
  readonly perRow: number
  readonly focus: number
}): {
  gaps: boolean
  contour: boolean
  first: number
  count: number
} => {
  // The header, pattern line, step line, six knob lines, message and footer.
  const fixed = 11
  const gridRows = Math.ceil(length / perRow)
  const grid = gridRows * LINES_PER_ROW
  const gaps = 3
  const contour = 4
  const all = { first: 0, count: length }
  if (fixed + grid + gaps + contour <= height) {
    return { gaps: true, contour: true, ...all }
  }

  if (fixed + grid + gaps <= height) {
    return { gaps: true, contour: false, ...all }
  }

  if (fixed + grid <= height) {
    return { gaps: false, contour: false, ...all }
  }

  const rows = Math.max(1, Math.floor((height - fixed) / LINES_PER_ROW))
  const page = rows * perRow
  const first = Math.floor(focus / page) * page
  return { gaps: false, contour: false, first, count: page }
}
