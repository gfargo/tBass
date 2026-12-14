import {
  loadSettings,
  mergeOptions,
  settingsPath,
  SHARED_SETTINGS,
} from '@gfargo/tsoundkit/settings'
import { DEFAULT_UNDO_STEPS } from '@gfargo/tsoundkit/undo'

/**
What `settings.json` can hold: the settings every app shares, how many
notes Backspace can take back, and where the export key saves.
*/
export const SETTINGS = {
  ...SHARED_SETTINGS,
  undo: 'number',
  exportFolder: 'string',
} as const

export const defaultSettingsPath = (): string => settingsPath('tbass')

export type StartOptions = {
  output: string | undefined
  stream: string | undefined
  latency: number | undefined
  undo: number
}

/**
The settings file, read with any problems as lines to show.
*/
export const readSettings = (file: string = defaultSettingsPath()) =>
  loadSettings(file, SETTINGS)

/**
How to start: flags typed on the command line win over the file.
*/
export const startOptions = (
  settings: ReturnType<typeof readSettings>['values'],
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
    },
    defined({
      output: settings.output,
      stream: settings.stream,
      latency: settings.latency,
      undo: settings.undo,
    }),
    defined(flags)
  )
}
