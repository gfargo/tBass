import { splitCommand } from '@gfargo/tsoundkit/players'
import { keysSettingReason } from '@gfargo/tsoundkit/keymap'
import { MIDI_AUTO, midiReason } from '@gfargo/tsoundkit/midi-input'
import {
  folderReason,
  latencyReason,
  loadSettings,
  mergeOptions,
  oneOfCheck,
  playerBufferReason,
  settingsPath,
  sharedSettings,
  type SettingValues,
} from '@gfargo/tsoundkit/settings'
import { THEME_SETTINGS } from '@gfargo/tsoundkit/theme'
import { DEFAULT_UNDO_STEPS, undoBudgetReason } from '@gfargo/tsoundkit/undo'
import { DEFAULT_COUNT_IN, MAX_COUNT_IN } from './machine.js'
import { outputNameReason } from './output.js'

/**
What `settings.json` can hold: the settings every app shares, how many
notes Backspace can take back, the bars of count-in before recording,
where the export key saves, and the colours: `auto` (the default) reads the
terminal's background, `dark` or `light` picks them. The shared settings are
the output, the stream command, the latency, how much the player buffers,
the keys for the shared actions and the MIDI keyboards to play from. tBass
never plays a file, so it has no `player`.
*/
export const SETTINGS = {
  ...sharedSettings([
    'output',
    'stream',
    'latency',
    'playerBuffer',
    'keys',
    'exportFolder',
    'midi',
  ]).schema,
  undo: 'number',
  countIn: 'number',
  theme: 'string',
} as const

/**
Why a theme can't be used: it must be auto, dark or light.
*/
const themeCheck = oneOfCheck(THEME_SETTINGS)

export const defaultSettingsPath = (): string => settingsPath('tbass')

export type StartOptions = {
  output: string | undefined
  stream: string | undefined
  latency: number | undefined
  playerBuffer: number | undefined
  undo: number
  countIn: number
  /**
  Which MIDI devices play the bass: `auto` for all of them, `off` for none,
  or part of a device's name, with the parts of it to use after a colon.
  */
  midi: string
}

export type Settings = SettingValues<typeof SETTINGS>

/**
Why a count-in can't be used, worded to follow its name, or undefined:
whole bars from 0 to 2, as in tDrums.
*/
export const countInReason = (value: number | undefined): string | undefined =>
  value === undefined ||
  (Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT_IN)
    ? undefined
    : `must be a whole number of bars from 0 to ${MAX_COUNT_IN}`

/**
Checks the count-in flag. Returns why it can't be used, such as `--count-in
must be a whole number of bars from 0 to 2`, or undefined.
*/
export const countInProblem = (
  value: number | undefined
): string | undefined => {
  const reason = countInReason(value)
  return reason === undefined ? undefined : `--count-in ${reason}`
}

/**
Checks the MIDI flag. Returns why it can't be used, or undefined.
*/
export const midiProblem = (value: string | undefined): string | undefined => {
  const reason = midiReason(value)
  return reason === undefined ? undefined : `--midi ${reason}`
}

/**
Why a command can't be split into words, or undefined: tSoundKit's own
reason, the one `--stream` gives.
*/
const commandReason = (value: string | undefined): string | undefined => {
  if (value === undefined) {
    return undefined
  }

  try {
    splitCommand(value)
    return undefined
  } catch (error) {
    return (error as Error).message
  }
}

/**
Why a value can't be used, worded to follow its name, or undefined. The
same checks as the flags, so the file and the flags agree.
*/
const checks: {
  readonly [K in keyof Settings]-?: (value: Settings[K]) => string | undefined
} = {
  output: (value) => outputNameReason(value),
  stream: commandReason,
  latency: latencyReason,
  playerBuffer: playerBufferReason,
  keys: (value) => (value === undefined ? undefined : keysSettingReason(value)),
  undo: (value) => (value === undefined ? undefined : undoBudgetReason(value)),
  countIn: countInReason,
  exportFolder: (value) =>
    value === undefined ? undefined : folderReason(value),
  midi: midiReason,
  theme: (value) => (value === undefined ? undefined : themeCheck(value)),
}

/**
The settings file, read with any problems as lines to show. A value that
isn't right is named in `problems` and left out, so its default is used.
*/
export const readSettings = (
  file: string = defaultSettingsPath()
): { values: Settings; problems: string[] } => {
  const { values: read, problems } = loadSettings(file, SETTINGS, {
    app: 'tBass',
  })
  const values: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(read)) {
    const check = checks[name as keyof Settings] as (
      value: unknown
    ) => string | undefined
    const problem = check(value)
    if (problem === undefined) {
      values[name] = value
    } else {
      problems.push(`"${name}" in ${file} ${problem}, so it was skipped`)
    }
  }

  return { values, problems }
}

/**
How to start: flags typed on the command line win over the file.
*/
export const startOptions = (
  settings: Settings,
  flags: Partial<StartOptions>
): StartOptions => {
  const defined = <T extends Record<string, unknown>>(values: T) =>
    Object.fromEntries(
      Object.entries(values).filter(([, value]) => value !== undefined)
    ) as Partial<T>
  return mergeOptions<StartOptions>(
    {
      output: undefined,
      stream: undefined,
      latency: undefined,
      playerBuffer: undefined,
      undo: DEFAULT_UNDO_STEPS,
      countIn: DEFAULT_COUNT_IN,
      midi: MIDI_AUTO,
    },
    defined({
      output: settings.output,
      stream: settings.stream,
      latency: settings.latency,
      playerBuffer: settings.playerBuffer,
      undo: settings.undo,
      countIn: settings.countIn,
      midi: settings.midi,
    }),
    defined(flags)
  )
}
