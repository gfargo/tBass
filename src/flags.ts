/**
The command-line flags, as meow reads them. `bin.ts` gives the same list to
the launch check, so a yes/no flag such as `--song` is never taken to need
the word after it.
*/
export const FLAGS = {
  tempo: { type: 'number', shortFlag: 't' },
  pattern: { type: 'number', shortFlag: 'p' },
  bank: { type: 'string' },
  output: { type: 'string' },
  stream: { type: 'string' },
  latency: { type: 'number' },
  // Left without a default, so the settings file can set it.
  undo: { type: 'number' },
  countIn: { type: 'number' },
  loops: { type: 'number', default: 1 },
  force: { type: 'boolean', default: false },
  sync: { type: 'boolean', default: false },
  // Left without a default, so the settings file can set it.
  midi: { type: 'string' },
  key: { type: 'string' },
  // `--no-fx` turns it off.
  fx: { type: 'boolean', default: true },
  song: { type: 'boolean', default: false },
  calibrate: { type: 'boolean', default: false },
} as const

/**
What the launch check needs: `export` writes a file and exits, so it works
in a script.
*/
export const LAUNCH = {
  name: 'tbass',
  plainCommands: ['export'],
  flags: FLAGS,
} as const
