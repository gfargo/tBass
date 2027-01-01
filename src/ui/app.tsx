import { copyTitle } from '@gfargo/tsoundkit/copies'
import { keyPart } from '@gfargo/tsoundkit/scales'
import { useApp, useInput, useWindowSize } from 'ink'
import React, {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import { syncNote, useHelp } from '@gfargo/tsoundkit/app-help'
import {
  Box,
  helpFooterText,
  HeaderLine,
  HelpScreen,
  MessageLine,
  Text,
  useFxState,
  useMessages,
} from '@gfargo/tsoundkit/ink'
import {
  fxPart,
  headerParts as sharedParts,
  type HeaderPart,
  playPart,
  recordParts,
  showWait,
  soundPart,
  tempoPart,
  unlessDefault,
} from '@gfargo/tsoundkit/header'
import type { ShownMessage } from '@gfargo/tsoundkit/messages'
import {
  midiPart,
  type MidiInput,
  type MidiInputEvent,
} from '@gfargo/tsoundkit/midi-input'
import { NOTE_EDIT_HINTS } from '@gfargo/tsoundkit/note-edit'
import { cellWidth } from '@gfargo/tsoundkit/text'
import { CannotSuspendError, suspendToShell } from '@gfargo/tsoundkit/terminal'
import { isTooSmall, TooSmallScreen } from '@gfargo/tsoundkit/too-small'
import type { BassMachine, MachineState } from '../machine.js'
import {
  chordText,
  isEmpty,
  noteName,
  stepNotes,
  type Step,
} from '../pattern.js'
import { Controls } from './controls.js'
import { KEYS, keyLabel, SONG_KEYS } from './keys.js'
import Grid, { Contour, LINES_PER_ROW, rowWidth } from './grid.js'
import { HELP, HELP_NOTES, helpSections, midiNote } from './help.js'
import Knobs from './knobs.js'
import Picker from './picker.js'
import Roll from './roll.js'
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
  /**
  The MIDI keyboards that play the bass, from --midi or the settings file.
  */
  readonly midi?: Pick<MidiInput, 'listen' | 'devices'> &
    Partial<Pick<MidiInput, 'turned'>>
  /**
  The link to tFx, when tBass sends to it: the header shows "→ tFx" and the
  look while they're linked.
  */
  readonly fxSend?: Parameters<typeof useFxState>[0]
}

export default function App({
  machine,
  onExport,
  midi: midiInput,
  fxSend,
}: AppProps) {
  const state = useSyncExternalStore(machine.subscribe, machine.getState)
  const fx = useFxState(fxSend)
  const { exit, suspendTerminal } = useApp()
  const controls = useMemo(
    () =>
      new Controls({
        machine,
        onExport,
        onKnob(device, name, value) {
          midiInput?.turned?.(device, name, value)
        },
        onQuit() {
          exit()
        },
        async onSuspend() {
          try {
            await suspendToShell(suspendTerminal)
          } catch (error: unknown) {
            machine.say(
              error instanceof CannotSuspendError
                ? `${error.message}: this terminal has no job control`
                : `Couldn't suspend: ${error instanceof Error ? error.message : String(error)}`
            )
          }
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

  const message = useMessages(machine.messages)

  const width = columns > 0 ? columns : 80
  const height = rows > 0 ? rows : 24
  const tooSmall = isTooSmall({ columns, rows }, MINIMUM)
  const [midiDevices, setMidiDevices] = useState(() => midiInput?.devices ?? [])
  const playMidi = useEffectEvent((event: MidiInputEvent) => {
    controls.handleMidi(event, { tooSmall })
  })
  useEffect(
    () =>
      midiInput?.listen({
        event(event) {
          playMidi(event)
        },
        devices({ connected, gone }) {
          setMidiDevices([...midiInput.devices])
          machine.resolve('midi')
          if (gone.length > 0) {
            // Nothing says where its wheel went.
            machine.bend(0)
          }

          machine.say(
            [
              connected.length > 0 && `${connected.join(', ')} connected`,
              gone.length > 0 && `${gone.join(', ')} unplugged`,
            ]
              .filter((text) => text !== false)
              .join('; ')
          )
        },
        problem(text) {
          machine.problem(text, 'midi')
        },
      }),
    [midiInput, machine]
  )

  const inner = width - 2
  const sections = useMemo(() => helpSections(), [])
  const syncText = machine.syncText(inner)
  // The help's page is turned here, so no key behind the help acts.
  const help = useHelp({
    ...HELP,
    notes:
      midiDevices.length > 0
        ? [...HELP_NOTES, midiNote(midiDevices)]
        : HELP_NOTES,
    open: showHelp,
    sections,
    width: inner,
    height: height - 3,
    problems: machine.messages.recall(),
    sync: syncText === undefined ? undefined : syncNote(syncText),
    keyRelease,
    keys: KEYS,
  })

  useInput((input, key) => {
    if (help.onKey(key)) {
      return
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
        keys={KEYS}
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
  const cursorStep = pattern.steps[state.cursor]!
  const stepEntryOn = state.stepEntry && !state.playing

  const footer = footerFor(
    viewFor(showHelp, picker !== undefined, machine.editor.active, stepEntryOn),
    inner,
    help.pages
  )

  return (
    <Box flexDirection="column" paddingX={1} height={height}>
      <Box flexShrink={0}>
        <HeaderLine
          parts={headerParts(state, fx, inner, midiDevices)}
          width={inner}
        />
      </Box>
      {showHelp ? (
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          <HelpScreen {...help.props} />
        </Box>
      ) : picker === undefined && machine.editor.active ? (
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          <Box marginTop={1} flexShrink={0}>
            <PatternLine state={state} inner={inner} />
          </Box>
          <Box marginTop={1} flexShrink={0}>
            <Roll
              machine={machine}
              playhead={playhead}
              width={inner}
              height={height - 7}
            />
          </Box>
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
                stepNotes(cursorStep).every((note) => samplePlays(state, note))
              )}
              {`   keys ${stepEntryOn ? 'write' : 'play'} ${noteName(state.octave * 12 + 12)}–${noteName(state.octave * 12 + 23)}`}
            </Text>
          </Box>
          {layout.contour ? (
            <Box marginTop={1} flexShrink={0}>
              <Contour wide pattern={pattern} playhead={playhead} height={3} />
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
        <MessageOrSync
          message={message}
          sync={showHelp ? undefined : state.sync}
          width={inner}
        />
        <Text dimColor wrap="truncate-end">
          {footer}
        </Text>
      </Box>
    </Box>
  )
}

/**
What tFx says about tBass's strip while they're linked.
*/
type FxState = Parameters<typeof fxPart>[0]

/**
The header's parts, in order, for this state, in `width` columns. Only what
is unusual shows: swing at 50% and a player that works say nothing, while a
sound problem always shows. While play waits for the other apps' next bar,
the playing label counts down the beats, in tSoundKit's words, as long as
fits in the room the label and the space left at the end of the line give
it, so no other part moves.
*/
export const headerParts = (
  state: MachineState,
  fx?: FxState,
  width = Infinity,
  midi: readonly string[] = []
): HeaderPart[] => {
  const { bank } = state
  const swing = Math.round(bank.swing * 100)
  const parts = sharedParts([
    { text: copyTitle('tBass'), bold: true, color: COLORS.brand },
    state.playing || !state.stepEntry
      ? playPart({ playing: state.playing, wait: state.barWait })
      : { text: '■ step entry', bold: true, color: 'accent' },
    state.songMode && { text: 'song', bold: true, color: COLORS.brand },
    tempoPart(bank.tempo),
    // Counting in, REC is dim beside the beats left, and goes before the
    // count-in so its number always fits.
    ...recordParts({
      armed: state.recording,
      countingIn: state.countingIn,
      rolling: state.playing && state.barWait === undefined,
      countInDrop: 3.5,
    }),
    state.chords && { text: 'chords', color: 'accent', drop: 2.5 },
    state.muted && { text: 'muted', bold: true, color: 'warning' },
    state.click && { text: 'click', color: 'accent', drop: 2 },
    unlessDefault(swing, 50, { text: `swing ${swing}%`, drop: 1 }),
    soundPart(state.sound),
    keyPart(),
    midiPart(midi, { playing: state.playingOn }),
    fxPart(fx),
  ])
  return showWait(parts, width)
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
    return helpFooterText(helpPages, inner, KEYS)
  }

  const play = `${keyLabel('playStop')} play  ${keyLabel('record')} rec`
  const help = `${keyLabel('help')} help`
  return fitFirst(
    [
      `ZSXDC… notes  ←→↑↓ edit  . step  ${play}  ${help}`,
      `${play}  ←→↑↓ edit  ${help}`,
      `${play}  ${help}`,
    ],
    inner
  )
}

/**
The first of `choices` that fits in `inner` cells, else the last.
*/
const fitFirst = (choices: readonly string[], inner: number): string =>
  choices.find((choice) => cellWidth(choice) <= inner) ?? choices.at(-1)!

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
The message showing, or else how sync stands.
*/
function MessageOrSync({
  message,
  sync = ' ',
  width,
}: {
  readonly message: ShownMessage | undefined
  readonly sync: string | undefined
  readonly width: number
}) {
  if (message !== undefined) {
    return <MessageLine message={message} width={width} />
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
  const close = `${keyLabel('silence')} close`
  return fitFirst(
    [
      `↑↓ hear a set  Tab pitched/keys  Enter load  ${close}  ZSXDC… play`,
      `↑↓ hear a set  Tab pitched/keys  Enter load  ${close}`,
      `↑↓ hear  Enter load  ${close}`,
    ],
    inner
  )
}

type View = 'main' | 'help' | 'picker' | 'roll' | 'step entry'

/**
What the keys line is for: the help, the picker or the roll when open, else
step entry while it's on, else the main keys.
*/
const viewFor = (
  help: boolean,
  picker: boolean,
  roll: boolean,
  stepEntry: boolean
): View =>
  help
    ? 'help'
    : picker
      ? 'picker'
      : roll
        ? 'roll'
        : stepEntry
          ? 'step entry'
          : 'main'

/**
The keys line in step entry, in as much room as there is. Exported for
tests.
*/
export const stepEntryFooter = (inner: number): string => {
  const help = `${keyLabel('help')} help`
  return fitFirst(
    [
      `ZSXDC… write a step  ← → move  ${keyLabel('takeBackNote')} take back  ' done  ${help}`,
      `ZSXDC… write  ' done  ${help}`,
    ],
    inner
  )
}

/**
The keys line for what's open: the help's, the picker's, step entry's or
the main keys, the last three with Ctrl+C where it fits.
*/
const footerFor = (view: View, inner: number, helpPages: number): string => {
  if (view === 'help') {
    return helpFooter(helpPages, inner)
  }

  if (view === 'roll') {
    return fitFirst(NOTE_EDIT_HINTS, inner)
  }

  const keys =
    view === 'picker'
      ? pickerFooter(inner)
      : view === 'step entry'
        ? stepEntryFooter(inner)
        : helpFooter(undefined, inner)
  return fitFirst([`${keys}  Ctrl+C quit`, keys], inner)
}

/**
What the grid says under an empty pattern, shorter in a narrow window.
Exported for tests.
*/
export const emptyText = (inner: number): string => {
  const record = keyLabel('record')
  return fitFirst(
    [
      `Empty pattern: press ' and type notes with Z–M, or ${record} to record.`,
      `Press ' and type notes, or ${record} to record.`,
    ],
    inner
  )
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
  return `step ${index + 1}: ${chordText(step)}${marks === '' ? '' : `, ${marks}`}`
}

/**
What fits in `height` rows: blank lines between the parts, the line's
contour (only when the steps fit on one row), and which steps of the grid show. When not every row of steps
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
  // The contour lines up with the grid's cells only when the steps fit on
  // one row; across rows it would line up with neither, so it stays out.
  if (length <= perRow && fixed + grid + gaps + contour <= height) {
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
