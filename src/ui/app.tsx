import { useApp, useInput, useWindowSize } from 'ink'
import React, {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  Box,
  helpFooterText,
  helpOwnsKey,
  helpPageStep,
  Text,
  turnHelpPage,
} from '@gfargo/tsoundkit/ink'
import { barWait } from '@gfargo/tsoundkit/sync'
import { CannotSuspendError, suspendToShell } from '@gfargo/tsoundkit/terminal'
import { isTooSmall, TooSmallScreen } from '@gfargo/tsoundkit/too-small'
import type { BassMachine, MachineState } from '../machine.js'
import { isEmpty, noteName, type Step } from '../pattern.js'
import { Controls } from './controls.js'
import { SONG_KEYS } from './keys.js'
import Grid, { Contour, LINES_PER_ROW, rowWidth } from './grid.js'
import Help, { helpLayout } from './help.js'
import Knobs from './knobs.js'
import Picker from './picker.js'
import { COLORS } from './theme.js'

/**
The smallest window the layout fits in.
*/
export const MIN_COLUMNS = 46
export const MIN_ROWS = 20
const MINIMUM = { columns: MIN_COLUMNS, rows: MIN_ROWS }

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

  const width = columns > 0 ? columns : 80
  const height = rows > 0 ? rows : 24
  const tooSmall = isTooSmall({ columns, rows }, MINIMUM)
  const inner = width - 2
  const help = {
    width: inner,
    height: height - 3,
    mode: keyRelease,
    syncText: machine.syncText(inner),
  }
  const helpPages = helpLayout(help).pages.length
  // The help's page, turned here so no key behind the help acts.
  // It opens on its first page.
  const [helpPage, setHelpPage] = useState(0)

  useInput((input, key) => {
    setShowNotice(false)
    if (showHelp && helpOwnsKey(key, helpPages)) {
      setHelpPage((page) => turnHelpPage(page, helpPageStep(key), helpPages))
      return
    }

    if (!showHelp) {
      setHelpPage(0)
    }

    controls.handleInput(input, key, { tooSmall })
  })

  if (tooSmall) {
    return (
      <TooSmallScreen
        app="tBass"
        columns={columns}
        rows={rows}
        minimum={MINIMUM}
        keepsGoing={state.playing ? 'The line keeps playing.' : undefined}
      />
    )
  }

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
  const stepEntryOn = state.stepEntry && !state.playing

  const footer = footerFor(
    viewFor(showHelp, picker !== undefined, stepEntryOn),
    inner,
    helpPages
  )

  return (
    <Box flexDirection="column" paddingX={1} height={height}>
      <Box flexShrink={0}>
        <Header state={state} inner={inner} keyRelease={keyRelease} />
      </Box>
      {showHelp ? (
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          <Help {...help} page={turnHelpPage(helpPage, 0, helpPages)} />
        </Box>
      ) : picker === undefined ? (
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          <Box marginTop={layout.gaps ? 1 : 0} flexShrink={0}>
            <PatternLine state={state} inner={inner} />
          </Box>
          <Box marginTop={layout.gaps ? 1 : 0} flexShrink={0}>
            <Grid
              emptyText={emptyText(inner)}
              pattern={pattern}
              cursor={state.cursor}
              playhead={playhead}
              perRow={perRow}
              first={layout.first}
              count={layout.count}
              width={inner}
            />
          </Box>
          <Box flexShrink={0}>
            <Text dimColor wrap="truncate-end">
              {stepText(
                state.cursor,
                cursorStep,
                samplePlays(state, cursorStep.note)
              )}
              {`   keys ${stepEntryOn ? 'write' : 'play'} ${noteName(state.octave * 12 + 12)}–${noteName(state.octave * 12 + 23)}`}
            </Text>
          </Box>
          {layout.contour ? (
            <Box marginTop={1} flexShrink={0}>
              <Contour
                pattern={pattern}
                playhead={playhead}
                height={3}
                wide={pattern.length <= perRow}
              />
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
              inUse={state.sample}
              width={inner}
              height={height - 4}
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

/**
One part of the header: its text, how it's drawn, and how soon it goes
when the window is too narrow for all of them (higher goes first; parts
with no `drop` always stay).
*/
export type HeaderPart = {
  readonly text: string
  /**
  Where the text starts with words drawn bold, such as the tempo's number.
  */
  readonly strong?: string
  readonly drop?: number
  readonly bold?: boolean
  readonly dim?: boolean
  readonly color?: string
}

/**
The space between parts of the header.
*/
const PART_GAP = '  '

/**
Columns the parts take, with the gaps between them.
*/
const partsLength = (list: readonly HeaderPart[]): number =>
  list.reduce((total, part) => total + [...part.text].length, 0) +
  PART_GAP.length * Math.max(0, list.length - 1)

/**
The playing label, which the countdown takes the place of while play waits
for the other apps' next bar.
*/
const PLAYING: HeaderPart = {
  text: '▶ playing',
  bold: true,
  color: COLORS.playhead,
}

/**
The header's parts with `playing` for the playing label.
*/
const partsFor = (
  state: MachineState,
  keyRelease: string,
  playing: HeaderPart
): HeaderPart[] => {
  const { bank } = state
  const swing = Math.round(bank.swing * 100)
  const parts: Array<HeaderPart | false> = [
    { text: 'tBass', bold: true, color: COLORS.brand },
    state.playing
      ? playing
      : state.stepEntry
        ? { text: '■ step entry', bold: true, color: COLORS.accent }
        : { text: '■ stopped' },
    state.songMode && { text: 'song', bold: true, color: COLORS.brand },
    {
      text: `${Math.round(bank.tempo * 10) / 10} BPM`,
      strong: `${Math.round(bank.tempo * 10) / 10}`,
    },
    // Counting in, REC is dim beside the beats left, and goes before the
    // count-in so its number always fits.
    state.recording &&
      (state.countingIn === undefined
        ? state.playing && state.barWait === undefined
          ? { text: '● REC', bold: true, color: COLORS.record }
          : { text: '● REC', dim: true }
        : { text: '● REC', dim: true, drop: 3.5 }),
    state.recording &&
      state.countingIn !== undefined && {
        text: `count-in ${state.countingIn}`,
        bold: true,
        color: COLORS.accent,
      },
    state.click && { text: 'click', color: COLORS.accent, drop: 2 },
    swing === 50
      ? { text: 'swing 50%', dim: true, drop: 4 }
      : { text: `swing ${swing}%`, drop: 1 },
    keyRelease === 'estimated' && {
      text: 'releases estimated',
      dim: true,
      drop: 3,
    },
    { text: `sound: ${state.sound}`, dim: true, drop: 5 },
  ]
  return parts.filter((part) => part !== false)
}

/**
The parts that fit in `width` columns: the ones that go first are left
out, whole, until the rest fit. Exported for tests.
*/
export const fitParts = (
  parts: readonly HeaderPart[],
  width: number
): HeaderPart[] => {
  let shown = [...parts]
  while (partsLength(shown) > width) {
    // The part that goes first, the last one on a tie.
    let worst: HeaderPart | undefined
    for (const part of shown) {
      if (part.drop !== undefined && part.drop >= (worst?.drop ?? 0)) {
        worst = part
      }
    }

    if (worst === undefined) {
      break
    }

    shown = shown.filter((part) => part !== worst)
  }

  return shown
}

/**
The header's parts, in order, for this state, in `width` columns. While
play waits for the other apps' next bar, the playing label counts down the
beats, in tSoundKit's words, as long as fits in the room the label and the
space left at the end of the line give it, so no other part moves.
*/
export const headerParts = (
  state: MachineState,
  keyRelease: string,
  width = Infinity
): HeaderPart[] => {
  const parts = partsFor(state, keyRelease, PLAYING)
  if (state.barWait === undefined) {
    return parts
  }

  const spare = Math.max(0, width - partsLength(fitParts(parts, width)))
  const text = barWait({
    ...state.barWait,
    room: [...PLAYING.text].length + spare,
  })
  return text === undefined
    ? parts
    : partsFor(state, keyRelease, {
        text,
        bold: true,
        color: COLORS.accent,
      })
}

/**
The app's name, whether it plays, the tempo and what else is on, as much
as fits on one line: the sound player goes first, then the swing while
it's even, the key-release note, the click and the swing.
*/
function Header({
  state,
  inner,
  keyRelease,
}: {
  readonly state: MachineState
  readonly inner: number
  readonly keyRelease: string
}) {
  const parts = fitParts(headerParts(state, keyRelease, inner), inner)
  return (
    <Text wrap="truncate-end">
      {parts.map((part, index) => (
        <Text key={part.text}>
          {index === 0 ? '' : PART_GAP}
          <Text bold={part.bold} dimColor={part.dim} color={part.color}>
            {part.strong === undefined ? null : <Text bold>{part.strong}</Text>}
            {part.text.slice(part.strong?.length ?? 0)}
          </Text>
        </Text>
      ))}
    </Text>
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
    return helpFooterText(helpPages)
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
  const after = `  ${pattern.length} ${pattern.length === 1 ? 'step' : 'steps'}${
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
The keys line while the sample set picker is open, shorter in a narrow
window. Exported for tests.
*/
export const pickerFooter = (inner: number): string => {
  const wide = '↑↓ hear a set  Tab pitched/keys  Enter play  Esc close'
  return wide.length <= inner ? wide : '↑↓ hear a set  Enter play  Esc close'
}

type View = 'main' | 'help' | 'picker' | 'step entry'

/**
What the keys line is for: the help or the picker when open, else step
entry while it's on, else the main keys.
*/
const viewFor = (help: boolean, picker: boolean, stepEntry: boolean): View =>
  help ? 'help' : picker ? 'picker' : stepEntry ? 'step entry' : 'main'

/**
The keys line in step entry, in as much room as there is. Exported for
tests.
*/
export const stepEntryFooter = (inner: number): string => {
  const wide =
    "ZSXDC… write a step  ← → move  Backspace take back  ' done  ? help"
  return wide.length <= inner ? wide : "ZSXDC… write  ' done  ? help"
}

/**
The keys line for what's open: the help's, the picker's, step entry's or
the main keys, the last three with Ctrl+C where it fits.
*/
const footerFor = (view: View, inner: number, helpPages: number): string => {
  if (view === 'help') {
    return helpFooter(helpPages, inner)
  }

  const keys =
    view === 'picker'
      ? pickerFooter(inner)
      : view === 'step entry'
        ? stepEntryFooter(inner)
        : helpFooter(undefined, inner)
  return keys.length + 13 <= inner ? `${keys}  Ctrl+C quit` : keys
}

/**
What the grid says under an empty pattern, shorter in a narrow window.
Exported for tests.
*/
export const emptyText = (inner: number): string => {
  const short = "Press ' and type notes, or Enter to record."
  const long =
    "Empty pattern: press ' and type notes with Z–M, or Enter to record."
  return long.length <= inner ? long : short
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
fits, as many rows as fit show around `focus` (the step playing, or else
the cursor), and the grid says which steps are out of sight.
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

  // As many rows as fit, a page at a time, with the last page filled from
  // the rows before it rather than left short.
  const rows = Math.max(1, Math.floor((height - fixed) / LINES_PER_ROW))
  const row = Math.floor(focus / perRow)
  const firstRow = Math.max(
    0,
    Math.min(Math.floor(row / rows) * rows, gridRows - rows)
  )
  return {
    gaps: false,
    contour: false,
    first: firstRow * perRow,
    count: rows * perRow,
  }
}
