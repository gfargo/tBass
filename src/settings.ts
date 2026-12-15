import os from 'node:os'
import path from 'node:path'
import { commandProblem } from '@gfargo/tsoundkit/players'
import {
  loadSettings,
  mergeOptions,
  settingsPath,
  SHARED_SETTINGS,
  type SettingValues,
} from '@gfargo/tsoundkit/settings'
import { DEFAULT_UNDO_STEPS, undoBudgetProblem } from '@gfargo/tsoundkit/undo'
import { DEFAULT_COUNT_IN, MAX_COUNT_IN } from './machine.js'
import { outputNameProblem } from './output.js'

/**
What `settings.json` can hold: the settings every app shares, how many
notes Backspace can take back, the bars of count-in before recording, and
where the export key saves.
*/
export const SETTINGS = {
  ...SHARED_SETTINGS,
  undo: 'number',
  countIn: 'number',
  exportFolder: 'string',
} as const

export const defaultSettingsPath = (): string => settingsPath('tbass')

export type StartOptions = {
  output: string | undefined
  stream: string | undefined
  latency: number | undefined
  undo: number
  countIn: number
}

export type Settings = SettingValues<typeof SETTINGS>

/**
Why a latency can't be used, or undefined.
*/
export const latencyProblem = (
  value: number | undefined
): string | undefined =>
  value === undefined || (Number.isFinite(value) && value >= 0 && value <= 2)
    ? undefined
    : '--latency needs a number of seconds from 0 to 2'

/**
Why a count-in can't be used, or undefined: whole bars from 0 to 2, as in
tDrums.
*/
export const countInProblem = (
  value: number | undefined
): string | undefined =>
  value === undefined ||
  (Number.isSafeInteger(value) && value >= 0 && value <= MAX_COUNT_IN)
    ? undefined
    : `--count-in needs a whole number of bars from 0 to ${MAX_COUNT_IN}`

/**
Why a value can't be used, with the flag's name in front, or undefined.
The same checks as the flags, so the file and the flags agree.
*/
const checks: {
  readonly [K in keyof Settings]-?: (value: Settings[K]) => string | undefined
} = {
  output: (value) => outputNameProblem(value),
  stream: (value) => commandProblem('--stream', value),
  // The command for playing a file, which tBass never does.
  player: () => undefined,
  latency: latencyProblem,
  undo: (value) => (value === undefined ? undefined : undoBudgetProblem(value)),
  countIn: countInProblem,
  exportFolder: (value) =>
    value?.trim() === '' ? '--exportFolder needs a folder' : undefined,
}

/**
A folder named in the settings file, as a full path: `~` is the home
folder, and a relative path starts from the settings file's own folder, so
it means the same wherever tBass is started.
*/
const settingFolder = (value: string, file: string): string => {
  const fromHome =
    value === '~' || value.startsWith('~/') || value.startsWith('~\\')
  return fromHome
    ? path.join(os.homedir(), value.slice(1))
    : path.resolve(path.dirname(file), value)
}

/**
The settings file, read with any problems as lines to show. A value that
isn't right is named in `problems` and left out, so its default is used.
*/
export const readSettings = (
  file: string = defaultSettingsPath()
): { values: Settings; problems: string[] } => {
  const { values: read, problems } = loadSettings(file, SETTINGS)
  const values: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(read)) {
    const check = checks[name as keyof Settings] as (
      value: unknown
    ) => string | undefined
    const problem = check(value)
    if (problem === undefined) {
      values[name] =
        name === 'exportFolder' ? settingFolder(value as string, file) : value
    } else {
      problems.push(
        `${problem.replace(/^--\S+/v, () => `"${name}" in ${file}`)}, so it was skipped`
      )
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
      undo: DEFAULT_UNDO_STEPS,
      countIn: DEFAULT_COUNT_IN,
    },
    defined({
      output: settings.output,
      stream: settings.stream,
      latency: settings.latency,
      undo: settings.undo,
      countIn: settings.countIn,
    }),
    defined(flags)
  )
}
