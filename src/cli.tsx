#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { claimCopy, copyFile } from '@gfargo/tsoundkit/copies'
import { Autosaver, saveProblems } from '@gfargo/tsoundkit/autosave'
import {
  boundKeysHelp,
  keyReleaseHelpText,
  keysHelpText,
  settingsHelpText,
  soundHelpText,
  syncHelpText,
} from '@gfargo/tsoundkit/help-text'
import {
  calibrateLatency,
  calibrationNotes,
  ClickTrack,
  clickTrackClock,
} from '@gfargo/tsoundkit/calibrate'
import { followJam } from '@gfargo/tsoundkit/jam'
import { startInKey } from '@gfargo/tsoundkit/scales'
import { openMidiInput } from '@gfargo/tsoundkit/midi-input'
import { startApp } from '@gfargo/tsoundkit/start'
import { applyTheme } from '@gfargo/tsoundkit/theme'
import { remindOfUpdate } from '@gfargo/tsoundkit/updates'
import {
  exportTarget,
  newExport,
  savedText,
  type ExportTarget,
} from '@gfargo/tsoundkit/export-file'
import { commandProblem } from '@gfargo/tsoundkit/players'
import { latencyProblem } from '@gfargo/tsoundkit/settings'
import {
  actionKeyLabel,
  applyKeysSetting,
  type SharedAction,
} from '@gfargo/tsoundkit/keymap'
import {
  exportProgressText,
  exportWav,
  nothingSavedText,
  wavLengthProblem,
} from '@gfargo/tsoundkit/wav-export'
import { syncMessages, type SyncPort } from '@gfargo/tsoundkit/sync'
import { slicesDirectory } from '@gfargo/tsoundkit/slices'
import { createAudioWorker } from '@gfargo/tsoundkit/worker'
import {
  DEFAULT_UNDO_STEPS,
  MAX_UNDO_STEPS,
  undoBudgetProblem,
} from '@gfargo/tsoundkit/undo'
import {
  checkTerminal,
  readFlags,
  wholeNumberProblem,
} from '@gfargo/tsoundkit/cli'
import meow from 'meow'
import React from 'react'
import {
  defaultBankPath,
  loadBank,
  PATTERN_SLOTS,
  serializeBank,
  songText,
  type Bank,
} from './bank.js'
import {
  BassEngine,
  CHANNELS,
  clampTempo,
  MAX_TEMPO,
  MIN_TEMPO,
} from './engine/engine.js'
import {
  EXPORT_RATE,
  exportFormat,
  MAX_LOOPS,
  patternToMidi,
  exportSeconds,
  patternToWav,
  renderSlices,
} from './export.js'
import { FLAGS, LAUNCH } from './flags.js'
import { controllerShow } from './lights.js'
import { BassMachine, DEFAULT_COUNT_IN, MAX_COUNT_IN } from './machine.js'
import { openOutput, outputNameProblem, SAMPLE_RATE } from './output.js'
import { sourceForSound, type SampleSource } from './samples.js'
import {
  countInProblem,
  defaultSettingsPath,
  midiProblem,
  readSettings,
  startOptions,
} from './settings.js'
import { joinOthers, SYNC_APP } from './sync.js'
import App from './ui/app.js'
import { COLORS } from './ui/theme.js'
import { helpSections } from './ui/help.js'
import { APP_KEYS, KEYS } from './ui/keys.js'
import { ACCENT_VELOCITY, MIDI_PARTS } from './midi.js'
import {
  HIGHEST_NOTE,
  LOWEST_NOTE,
  MAX_CHORD,
  MAX_STEPS,
  noteName,
} from './pattern.js'

/* eslint-disable unicorn/no-incorrect-template-string-interpolation -- the help shows literal {rate} placeholders */
/**
The first key of a shared action, as the keys setting left it, for the help.
*/
const firstKey = (action: SharedAction): string =>
  actionKeyLabel(KEYS, action, { first: true })

/**
The --help text. Built only for --help, once the keys setting is applied,
so it lists the keys as the user bound them.
*/
const helpText = (): string =>
  `
  Usage
    $ tbass                    Play
    $ tbass export [file]      Write the current pattern to a .wav or .mid file;
                               with no file named, a .wav in your exportFolder
                               setting
    $ tbass export [file] --song
                               Write the song (the chain of patterns) instead

  Options
    --tempo, -t      Tempo in BPM
    --pattern, -p    Pattern to start on, or to export, 1-${PATTERN_SLOTS}
    --bank           Where patterns are saved (default: ${defaultBankPath()})
    --output         Sound output to use: pacat, aplay, sox, ffplay, ..., or none
    --stream         Custom command that plays raw audio from stdin,
                     e.g. "pacat --raw --rate={rate} --channels={channels}"
    --latency        Output latency in seconds, to line up recorded notes
    --undo           Changes ${firstKey('takeBackNote')} can take back, 0-${MAX_UNDO_STEPS} (default ${DEFAULT_UNDO_STEPS})
    --count-in       Bars of clicks before recording starts, 0-${MAX_COUNT_IN} (default ${DEFAULT_COUNT_IN})
    --sync           Play in time with tPiano, tDrums, tBand or tSynth running
                     with --sync in another terminal
    --key            Keep what you play in a scale: a key next to it plays the
                     nearest note in it. A scale such as "D celtic" or "Am",
                     an instrument such as "C harmonica" or "D whistle", or
                     its notes, as in "D E F G A C"
    --midi           MIDI keyboards to play from: auto (default: every one
                     plugged in, now or later), off, or part of a device's
                     name, such as --midi keystep; and which parts of it,
                     such as auto:keys or keystep:keys+knobs. In a jam (--sync)
                     it plays only while it's the app picked with the device or
                     track buttons, as auto:active+active-knobs does; auto:all
                     plays it always
    --no-fx          Don't send to tFx (sends only while tFx is running)
    --calibrate      Measure how late your sound plays before you start: tap
                     Space along to four bars of clicks, and Enter saves the
                     result as your latency setting, Esc skips
    --loops          With export: how many times to play the pattern or
                     song, 1-${MAX_LOOPS} (default 1)
    --song           With export: write the song instead of the pattern
    --force          With export: replace the file if it already exists

  Writing a line
    With the pattern stopped, move to a step with ← →, set its pitch with
    ↑ ↓ (or press ' and type notes with Z–M), then . turns it on or off,
    , accents it and ; slides it into the next note. ${firstKey('playStop')} plays the line.
    For a longer one, 8 doubles it: the line plays twice, and the second
    time is there to change. A pattern holds up to ${MAX_STEPS} steps.

  Chords and the piano roll
    K has keys held together play and record as a chord, up to ${MAX_CHORD}
    notes on a step; K again goes back to one note at a time. Ctrl+E puts the
    pattern on a piano roll to edit: ← → pick a note and Tab all of them,
    then ↑ ↓ transpose, , . move, [ ] change the length, I copies, Delete
    removes, U takes back, and Esc is done.

  MIDI keyboards
    A MIDI keyboard plays the bass as the note keys do, one note at a
    time until K turns chords on. A key struck harder than velocity ${ACCENT_VELOCITY} is an accent. Notes past
    ${noteName(LOWEST_NOTE)} to ${noteName(HIGHEST_NOTE)} play in the nearest octave there. Its first five knobs,
    from the left, turn the cutoff, resonance, env mod, decay and drive.
    Drum pads are left out: --midi auto:keys+pads+knobs plays them too.

${soundHelpText('tBass')}

  Sample sets
    \` picks a sample set cut in tSampler for the bass to play, through
    its filter: sets are read from ${slicesDirectory()}
    (TSOUNDKIT_SLICES_DIR moves it). The set is saved with your sound.

${settingsHelpText({
  file: defaultSettingsPath(),
  flags: ['output', 'stream', 'latency', 'undo', 'count-in', 'midi'],
  more: '"exportFolder" sets where the export key and tbass export (with no file named) save.',
  boundKeys: true,
})}

${syncHelpText('tBass')}

${keyReleaseHelpText('Holding notes', 'A note sounds for as long as you hold its key in')}

  Colors
    tBass reads the terminal's background and picks colours that read on
    it; the "theme" setting (dark or light) chooses instead. Set NO_COLOR
    to draw without colors. The playing step then shows in reverse video
    and the cursor is underlined.
${keysHelpText(helpSections())}
`

const cli = readFlags(
  (_argv, help = '') =>
    meow(help, {
      importMeta: import.meta,
      flags: FLAGS,
    }),
  {
    ...LAUNCH,
    help: boundKeysHelp(
      KEYS,
      { file: defaultSettingsPath(), own: APP_KEYS, app: 'tBass' },
      helpText
    ),
  }
)
/* eslint-enable unicorn/no-incorrect-template-string-interpolation -- end of help text */

const fail = (message: string): never => {
  console.error(message)
  process.exit(1)
}

const flagProblem =
  wholeNumberProblem('pattern', cli.flags.pattern, 1, PATTERN_SLOTS) ??
  wholeNumberProblem('loops', cli.flags.loops, 1, MAX_LOOPS) ??
  (cli.flags.undo === undefined
    ? undefined
    : undoBudgetProblem(cli.flags.undo)) ??
  latencyProblem(cli.flags.latency) ??
  countInProblem(cli.flags.countIn) ??
  outputNameProblem(cli.flags.output) ??
  midiProblem(cli.flags.midi) ??
  startInKey(cli.flags.key) ??
  commandProblem('--stream', cli.flags.stream)
if (flagProblem !== undefined) {
  fail(flagProblem)
}

const { tempo } = cli.flags
if (tempo !== undefined && !(tempo >= MIN_TEMPO && tempo <= MAX_TEMPO)) {
  fail(
    `--tempo must be a number of beats per minute from ${MIN_TEMPO} to ${MAX_TEMPO}`
  )
}

const { values: settings, problems: settingsProblems } = readSettings()
const options = startOptions(settings, {
  output: cli.flags.output,
  stream: cli.flags.stream,
  latency: cli.flags.latency,
  undo: cli.flags.undo,
  countIn: cli.flags.countIn,
  midi: cli.flags.midi,
})

// A second tBass goes by a name of its own, and keeps its own patterns. An
// export reads the first's, or those in --bank.
if (cli.input.length === 0) {
  await claimCopy(SYNC_APP)
}

const bankFile = path.resolve(
  cli.flags.bank ?? copyFile(SYNC_APP, defaultBankPath())
)
const loaded = loadBank(bankFile)
let { bank } = loaded
if (cli.flags.tempo !== undefined) {
  bank = { ...bank, tempo: clampTempo(cli.flags.tempo) }
}

if (cli.flags.pattern !== undefined) {
  bank = { ...bank, current: cli.flags.pattern - 1 }
}

// The keys setting moves the shared actions, so the footers, the help and
// the key matching all follow it.
const notices: Array<{ text: string; short?: string; id?: string }> = [
  ...settingsProblems,
  ...applyKeysSetting(KEYS, settings.keys, {
    own: APP_KEYS,
    app: 'tBass',
    source: defaultSettingsPath(),
  }),
].map((text) => ({ text }))
if (loaded.problem !== undefined) {
  notices.push({ text: loaded.problem, short: loaded.short })
}

/**
What to say when the set a WAV should play couldn't be loaded.
*/
const wavProblem = (sampled: {
  source?: SampleSource
  problem?: string
}): string | undefined =>
  sampled.problem === undefined
    ? undefined
    : `${sampled.problem}, so the WAV plays saw`

/**
Write the current pattern, or the song, `--loops` times through. `replace` false
refuses to write over a file that's there. A WAV plays the sample set the
sample wave plays, loaded at the export's rate; when the set can't be
loaded it renders with the saw, and the reason comes back.
*/
const writeExport = (
  file: string,
  current: Bank,
  {
    replace = false,
    loops = cli.flags.loops,
    song = false,
  }: { replace?: boolean; loops?: number; song?: boolean } = {}
): string | undefined => {
  let problem: string | undefined
  let data: Uint8Array
  const chain = song ? current.song : undefined
  if (exportFormat(file) === 'mid') {
    data = patternToMidi(current, {
      loops,
      chain,
      name: song ? 'tBass song' : `tBass pattern ${current.current + 1}`,
    })
  } else {
    const sampled =
      current.sound.wave === 'sample'
        ? sourceForSound(current.sound, { sampleRate: EXPORT_RATE })
        : {}
    const tooLong = wavLengthProblem(exportSeconds(current, { loops, chain }))
    if (tooLong !== undefined) {
      throw new Error(`${tooLong}; nothing was saved`)
    }

    problem = wavProblem(sampled)
    data = patternToWav(current, { loops, chain, source: sampled.source })
  }

  fs.writeFileSync(file, data, { flag: replace ? 'w' : 'wx' })
  return problem
}

if (cli.input[0] === 'export' && cli.flags.calibrate) {
  fail('--calibrate goes with playing: tbass --calibrate')
}

if (cli.input[0] === 'export') {
  const { song } = cli.flags
  if (song && bank.song.length === 0) {
    fail(
      'The song is empty. Add patterns to it with 6 in tBass, then export again.'
    )
  }

  // With no file named, the export goes in the exportFolder setting, as the 9
  // key does; a path typed here is taken from the folder you're in.
  const target = exportTarget({
    named: cli.input[1],
    force: cli.flags.force,
    folder: settings.exportFolder,
    name: song ? 'tbass-song' : `tbass-pattern-${bank.current + 1}`,
  })
  if ('problem' in target) {
    fail(target.problem)
  }

  const { file, named, replace } = target as ExportTarget
  if (exportFormat(file) === undefined) {
    fail(
      `Can't export to ${path.basename(file)}: tBass writes .wav or .mid files.`
    )
  }

  try {
    if (!named) {
      // The exportFolder setting may name a folder that isn't there yet.
      fs.mkdirSync(path.dirname(file), { recursive: true })
    }

    const problem = writeExport(file, bank, { replace, song })
    if (problem !== undefined) {
      console.error(problem)
    }
  } catch (error) {
    fail(`Couldn't write ${file}: ${(error as Error).message}`)
  }

  console.log(
    song
      ? `Wrote the song (${songText(bank.song)}) to ${file}`
      : `Wrote pattern ${bank.current + 1} to ${file}`
  )
  process.exit(0)
} else if (cli.input.length > 0) {
  fail(`Unknown command "${cli.input[0]}". Run tbass --help.`)
} else if (cli.flags.song) {
  fail(
    '--song goes with export: tbass export [file] --song. In tBass, 7 plays the song.'
  )
}

// Checked after the flags, so a mistyped flag in a script is named as such
// rather than as a missing terminal.
checkTerminal(LAUNCH)

/**
Join tPiano, tDrums and tBand (`--sync`). Without them, play on its own.
*/
const joinSync = async (): Promise<SyncPort | undefined> => {
  if (!cli.flags.sync) {
    return undefined
  }

  try {
    return await joinOthers(bank.tempo)
  } catch {
    notices.push({ text: syncMessages.unreachable('tBass') })
    return undefined
  }
}

// The colours: the theme setting, or else the terminal's background, asked
// before Ink takes the terminal.
await applyTheme(settings.theme)

if (cli.flags.calibrate) {
  // The check plays on an output of its own, with only the clicks and no
  // send to tFx.
  const track = new ClickTrack(SAMPLE_RATE, { channels: CHANNELS })
  const outcome = await calibrateLatency({
    app: 'tBass',
    goOn: 'plays',
    color: COLORS.brand,
    warning: COLORS.accent,
    file: defaultSettingsPath(),
    async open() {
      const { output, problems } = await openOutput(track, {
        prefer: options.output,
        stream: options.stream,
        playerBuffer: options.playerBuffer,
      })
      return {
        clock:
          output.kind === 'stream' ? clickTrackClock(output, track) : undefined,
        problems,
        close() {
          output.close()
        },
      }
    },
  })
  if (outcome.quit) {
    process.exit(0)
  }

  options.latency = outcome.latency ?? options.latency
  notices.push(...calibrationNotes(outcome, 'tBass').map((text) => ({ text })))
}

const engine = new BassEngine(
  SAMPLE_RATE,
  () => bank.patterns[bank.current]!,
  bank.sound
)
// While tFx is running it gets a copy of the sound to add its reverb and
// echo to. Only the live output is sent: not calibration or export.
const [{ output, problems }, link] = await Promise.all([
  openOutput(engine, {
    fx: cli.flags.fx && { app: 'tbass' },
    prefer: options.output,
    stream: options.stream,
    latency: options.latency,
    playerBuffer: options.playerBuffer,
  }),
  joinSync(),
])
if (output.kind !== 'stream' && problems.length > 0) {
  notices.push({ text: `Sound: ${problems.join('; ')}` })
}

let latestBank = bank
const saveProblem = (error: Error) =>
  `Couldn't save patterns to ${bankFile}: ${error.message}`
// Saves a moment after a change, and on quit. A file that couldn't be read
// or copied aside is left alone. A failed save shows until one works.
const saver = new Autosaver({
  file: bankFile,
  content: () => (loaded.keep ? undefined : serializeBank(latestBank)),
  saved: loaded.isNew ? undefined : serializeBank(bank),
  ...saveProblems(() => machine.messages, {
    text: saveProblem,
    short: "Couldn't save the patterns",
  }),
})

// Sets marked in the picker are read on a thread of their own, started now
// so the first one doesn't wait for it. startApp stops it on the way out.
const audioWorker = createAudioWorker()
audioWorker.warm()

const machine = new BassMachine({
  bank,
  engine,
  output,
  worker: audioWorker,
  undo: options.undo,
  countIn: options.countIn,
  sync: link,
  onBankChange(next) {
    latestBank = next
    saver.change()
  },
})
latestBank = machine.bank

output.onProblem = (message) => {
  machine.problem(message, 'sound')
}

output.onNotice = (message) => {
  machine.resolve('sound')
  machine.changed()
  machine.say(message)
}

// MIDI keyboards play it, those plugged in later too. Without MIDI on the
// machine it plays on, and says so only when a device was asked for. Opened
// last, so the app hears of any device plugged in from here on.
const midi = await openMidiInput({
  want: options.midi,
  only: MIDI_PARTS,
})
if (midi.problem !== undefined) {
  // It clears once the device is plugged in.
  notices.push({ text: midi.problem, id: 'midi' })
}

// The controller's buttons, and in a jam whose turn it is to be played.
const leaveJam = followJam({
  app: SYNC_APP,
  input: midi.input,
  link: link?.jam,
  button(button) {
    machine.pressButton(button)
  },
  playing: () => machine.playing,
  held: {
    undo() {
      machine.clearPattern()
    },
    loop() {
      machine.doublePattern()
    },
    nextTrack() {
      machine.copyToNext()
    },
  },
  stop() {
    if (machine.playing) {
      machine.stop()
    }
  },
  changed({ active, app }) {
    machine.setPlayingOn(app, active)
  },
  level(text) {
    machine.say(text)
  },
  key(text) {
    machine.say(text)
  },
  sounding: () => machine.sounding,
})

// What went wrong as tBass started, each on its own until Esc; the help
// lists them all.
for (const [index, { text, short, id }] of notices.entries()) {
  machine.problem(text, id ?? `start ${index}`, short)
}

// Its screen says what the app is doing.
const showOnController = () => {
  midi.input?.show(controllerShow(machine.getState()))
}

showOnController()
machine.subscribe(showOnController)

/**
The export key: the current pattern once through, as WAV and MIDI, or in
song mode the song.
*/
const onExport = async (): Promise<string> => {
  const current = machine.bank
  const song = machine.songMode
  // The exportFolder setting, or the folder tBass started in; two presses in
  // the same second get their own files.
  const target = await newExport({
    folder: settings.exportFolder,
    name: song ? 'tbass-song' : `tbass-pattern-${current.current + 1}`,
  })
  // The set playing now, when the export plays one: already loaded and its
  // notes made, so the line doesn't stall for it.
  const sampled = machine.exportSource(current.sound, EXPORT_RATE)
  const problem = wavProblem(sampled)
  const chain = song ? current.song : undefined
  const tooLong = wavLengthProblem(exportSeconds(current, { loops: 1, chain }))
  if (tooLong !== undefined) {
    return `${tooLong}; nothing was saved`
  }

  // Rendered and written a slice at a time, so the line keeps playing while
  // it exports.
  const wavFile = target.file('.wav')
  const wavName = path.basename(wavFile)
  try {
    await exportWav(
      wavFile,
      renderSlices(current, { loops: 1, chain, source: sampled.source }),
      {
        sampleRate: EXPORT_RATE,
        // A file made since the name was picked is never written over.
        replace: false,
        onProgress(fraction) {
          machine.say(exportProgressText(wavName, fraction))
        },
      }
    )
  } catch (error) {
    return nothingSavedText(error, { file: wavFile })
  }

  writeExport(target.file('.mid'), current, { loops: 1, song })
  const saved = savedText(target)
  return problem === undefined ? saved : `${saved}. ${problem}.`
}

// Looked up in the background, once a day, and quiet when there's nothing new.
void remindOfUpdate({
  app: 'tBass',
  from: import.meta.url,
  say(text) {
    machine.say(text)
  },
})

// Ctrl+C, a kill or a closed window (SIGINT, SIGTERM, SIGHUP, SIGQUIT)
// unmounts the app, so Ink puts the terminal back, and the patterns are
// saved before the process ends, with 128 plus the signal's number.
await startApp(
  <App
    machine={machine}
    midi={midi.input}
    fxSend={output.fxSend}
    onExport={onExport}
  />,
  () => {
    leaveJam()
    // An open device would keep the process alive.
    midi.input?.close()
    machine.dispose()
    output.close()
    saver.close()
    const { problem } = saver
    if (problem === undefined) {
      return true
    }

    try {
      console.error(saveProblem(problem))
    } catch {
      // The terminal may already be gone.
    }

    return false
  }
)
