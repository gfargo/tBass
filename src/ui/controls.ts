import { KeyTracker, type InputMode } from '@gfargo/tsoundkit/key-tracker'
import { normalizeKey, splitKeys, type KeyPress } from '@gfargo/tsoundkit/keys'
import type { Key } from 'ink'
import type { BassMachine } from '../machine.js'
import { isEmpty } from '../pattern.js'
import type { SampleSetInfo } from '../samples.js'
import {
  KNOB_BIG_STEP,
  KNOB_INFO,
  KNOB_STEP,
  KNOBS,
  type SampleMode,
} from '../sound.js'
import { noteOffset, PICKER_KEY, sharedAction, SONG_KEYS } from './keys.js'

/**
What a press would clear on its second press: \ the pattern, ~ the song.
*/
const clearKind = (press: KeyPress): 'pattern' | 'song' | undefined => {
  if (sharedAction(press) === 'clear') {
    return 'pattern'
  }

  return press.char === SONG_KEYS.play && press.shift && !press.ctrl
    ? 'song'
    : undefined
}

/**
What the arrows do: ← → move the cursor (Shift: a beat), ↑ ↓ change the
step's pitch (Shift: an octave).
*/
const ARROWS: Partial<Record<string, readonly ['cursor' | 'pitch', number]>> = {
  left: ['cursor', -1],
  right: ['cursor', 1],
  up: ['pitch', 1],
  down: ['pitch', -1],
}

/**
The sample set picker, while it's open: the sets, the one picked and how
it will play.
*/
export type PickerState = {
  readonly sets: readonly SampleSetInfo[]
  readonly index: number
  readonly mode: SampleMode
}

export type ControlsState = {
  readonly showHelp: boolean
  readonly keyRelease: InputMode
  readonly picker: PickerState | undefined
}

export type ControlsOptions = {
  readonly machine: BassMachine
  readonly onExport?: () => string | Promise<string>
  readonly onQuit?: () => void
  readonly onSuspend?: () => void
}

/**
Turns key presses into what tBass does. Note keys go through a key
tracker, so a held key holds its note where the terminal reports key
releases and is estimated where it doesn't. Knob keys turn on each press
and each repeat, so holding one sweeps the knob.
*/
export class Controls {
  private state: ControlsState
  private readonly listeners = new Set<() => void>()
  private readonly tracker: KeyTracker
  /**
  The note each held key started, and whether Shift was down.
  */
  private readonly held = new Map<string, number>()
  private readonly accents = new Map<string, boolean>()
  private exporting = false
  /**
  What a first press of \ or ~ asks to clear, and the message asking for
  the key again, while it waits for it.
  */
  private clearAsk: { kind: 'pattern' | 'song'; message: string } | undefined

  constructor(private readonly options: ControlsOptions) {
    this.tracker = new KeyTracker({
      onDown: (char) => {
        this.noteDown(char)
      },
      onUp: (char) => {
        this.noteUp(char)
      },
    })
    this.state = {
      showHelp: false,
      keyRelease: this.tracker.mode,
      picker: undefined,
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState = (): ControlsState => this.state

  dispose(): void {
    this.tracker.releaseAll()
    this.tracker.dispose()
    this.listeners.clear()
  }

  /**
  Ink's `useInput` arguments. Keys that reached the app in one read, as a
  chord or while a frame was drawing, are taken one at a time.
  */
  handleInput(input: string, key: Key): void {
    for (const [each, flags] of splitKeys(input, key)) {
      this.handle(normalizeKey(each, flags))
    }
  }

  /**
  One key press, repeat or release.
  */
  handle(press: KeyPress): void {
    const { machine } = this.options
    if (
      this.clearAsk !== undefined &&
      press.type !== 'release' &&
      press.type !== 'repeat' &&
      clearKind(press) !== this.clearAsk.kind
    ) {
      this.cancelClear()
    }

    const offset = press.ctrl || press.meta ? undefined : noteOffset(press.char)
    if (
      offset !== undefined &&
      !this.state.showHelp &&
      this.state.picker === undefined
    ) {
      this.accents.set(press.char, press.shift)
      this.tracker.handle(press.char, press.type)
      this.syncMode()
      return
    }

    if (press.type === 'release') {
      return
    }

    if (press.type === undefined) {
      this.tracker.noteLegacyInput()
      this.syncMode()
    }

    const repeat = press.type === 'repeat'
    const shared = sharedAction(press)
    if (this.state.picker !== undefined) {
      this.pickerKey(this.state.picker, press, shared)
      return
    }

    if (this.state.showHelp) {
      if (shared === 'help' || shared === 'silence') {
        this.set({ showHelp: false })
      } else if (shared === 'suspend' || shared === 'quit') {
        this.shared(shared, press)
      }

      return
    }

    if (shared !== undefined) {
      // Tempo keys may repeat; the rest act once per press.
      if (repeat && shared !== 'tempoDown' && shared !== 'tempoUp') {
        return
      }

      this.shared(shared, press)
      return
    }

    // Knobs turn on every press and repeat, so holding sweeps.
    for (const knob of KNOBS) {
      const { down, up } = KNOB_INFO[knob]
      if (press.char === down || press.char === up) {
        const size = press.shift ? KNOB_BIG_STEP : KNOB_STEP
        machine.turnKnob(knob, press.char === up ? size : -size)
        return
      }
    }

    const move = press.name === undefined ? undefined : ARROWS[press.name]
    if (move !== undefined) {
      const [kind, by] = move
      const size = press.shift ? by * (kind === 'cursor' ? 4 : 12) : by
      if (kind === 'cursor') {
        machine.moveCursor(size)
      } else {
        machine.nudgePitch(size)
      }

      return
    }

    if (repeat) {
      return
    }

    this.other(press)
  }

  private other(press: KeyPress): void {
    const { machine } = this.options
    if (/^[1-4]$/v.test(press.char)) {
      const slot = Number(press.char) - 1
      if (press.shift) {
        machine.copyPatternTo(slot)
      } else {
        machine.selectPattern(slot)
      }

      return
    }

    switch (press.char) {
      case '.': {
        if (press.shift) {
          machine.rotate(1)
        } else {
          machine.toggleStep()
        }

        break
      }

      case ',': {
        if (press.shift) {
          machine.rotate(-1)
        } else {
          machine.toggleAccent()
        }

        break
      }

      case ';': {
        machine.toggleSlide()
        break
      }

      case '[': {
        if (press.shift) {
          machine.transpose(-1)
        } else {
          machine.changeOctave(-1)
        }

        break
      }

      case ']': {
        if (press.shift) {
          machine.transpose(1)
        } else {
          machine.changeOctave(1)
        }

        break
      }

      case 'l': {
        machine.changeLength(press.shift ? -1 : 1)
        break
      }

      case SONG_KEYS.add: {
        if (press.shift) {
          machine.removeFromSong()
        } else {
          machine.addToSong()
        }

        break
      }

      case SONG_KEYS.play: {
        if (press.shift) {
          this.clearSong()
        } else {
          machine.toggleSong()
        }

        break
      }

      case 'a': {
        machine.toggleWave()
        break
      }

      case PICKER_KEY: {
        this.openPicker()
        break
      }

      case 'f': {
        machine.cycleSwing()
        machine.say(
          `Swing ${Math.round(machine.bank.swing * 100)}%${machine.bank.swing === 0.5 ? ' (straight)' : ''}`
        )
        break
      }

      default: {
        break
      }
    }
  }

  /**
  Open the sample set picker on the set playing now, or say there are none.
  */
  private openPicker(): void {
    const { machine } = this.options
    const sets = machine.sampleSets()
    if (sets.length === 0) {
      machine.say(
        `No sample sets in ${machine.sampleFolder} yet. Cut some in tSampler.`,
        8
      )
      return
    }

    const chosen = machine.bank.sound.sample
    const index = Math.max(
      0,
      sets.findIndex((set) => set.name === chosen?.set)
    )
    this.set({
      picker: { sets, index, mode: chosen?.mode ?? 'pitched' },
    })
  }

  /**
  A key while the picker is open: ↑ ↓ pick a set, ← → pitched or keys,
  Enter plays it, Esc or K closes.
  */
  private pickerKey(
    picker: PickerState,
    press: KeyPress,
    shared: ReturnType<typeof sharedAction>
  ): void {
    const { machine } = this.options
    if (shared === 'quit') {
      this.options.onQuit?.()
      return
    }

    if (press.name === 'up' || press.name === 'down') {
      const by = press.name === 'up' ? -1 : 1
      const { length } = picker.sets
      this.set({
        picker: {
          ...picker,
          index: (((picker.index + by) % length) + length) % length,
        },
      })
      return
    }

    // The rest act once per press.
    if (press.type === 'repeat') {
      return
    }

    if (press.name === 'left' || press.name === 'right') {
      this.set({
        picker: {
          ...picker,
          mode: picker.mode === 'pitched' ? 'keys' : 'pitched',
        },
      })
    } else if (press.name === 'return') {
      this.set({ picker: undefined })
      machine.pickSampleSet(picker.sets[picker.index]!.name, picker.mode)
    } else if (shared === 'silence' || press.char === PICKER_KEY) {
      this.set({ picker: undefined })
    }
  }

  private shared(
    action: NonNullable<ReturnType<typeof sharedAction>>,
    press: KeyPress
  ): void {
    const { machine } = this.options
    switch (action) {
      case 'playStop': {
        machine.togglePlay()
        break
      }

      case 'record': {
        machine.toggleRecord()
        break
      }

      case 'takeBackNote': {
        machine.takeBack()
        break
      }

      case 'clear': {
        this.clear()
        break
      }

      case 'tempoDown': {
        machine.changeTempo(press.shift ? -5 : -1)
        break
      }

      case 'tempoUp': {
        machine.changeTempo(press.shift ? 5 : 1)
        break
      }

      case 'tapTempo': {
        machine.tapTempo()
        break
      }

      case 'click': {
        machine.toggleClick()
        break
      }

      case 'exportMidi': {
        this.export()
        break
      }

      case 'help': {
        this.set({ showHelp: true })
        break
      }

      case 'silence': {
        this.tracker.releaseAll()
        machine.silence()
        break
      }

      case 'suspend': {
        this.tracker.releaseAll()
        this.options.onSuspend?.()
        break
      }

      case 'quit': {
        this.tracker.releaseAll()
        this.options.onQuit?.()
        break
      }

      // Neither is in tBass: it has no layers and no snap to a grid.
      case 'takeBackLayer':
      case 'quantize': {
        break
      }
    }
  }

  /**
  \ clears the pattern on its second press: a cleared pattern can't be
  taken back.
  */
  private clear(): void {
    const { machine } = this.options
    if (this.asked('pattern')) {
      machine.clearPattern()
      return
    }

    const slot = machine.bank.current + 1
    if (isEmpty(machine.pattern)) {
      machine.say(`Pattern ${slot} is empty already`)
      return
    }

    this.ask('pattern', String.raw`Press \ again to clear pattern ${slot}`)
  }

  /**
  ~ clears the song on its second press, as \ does the pattern.
  */
  private clearSong(): void {
    const { machine } = this.options
    if (this.asked('song')) {
      machine.clearSong()
      return
    }

    if (machine.bank.song.length === 0) {
      machine.clearSong()
      return
    }

    this.ask('song', 'Press ~ again to clear the song')
  }

  /**
  Whether this press answers a waiting ask to clear `kind`. Forgets the
  ask either way.
  */
  private asked(kind: 'pattern' | 'song'): boolean {
    const ask = this.clearAsk
    this.clearAsk = undefined
    return ask?.kind === kind && this.options.machine.message === ask.message
  }

  private ask(kind: 'pattern' | 'song', message: string): void {
    this.clearAsk = { kind, message }
    this.options.machine.say(message)
  }

  private cancelClear(): void {
    const { machine } = this.options
    if (machine.message === this.clearAsk?.message) {
      machine.say(undefined)
    }

    this.clearAsk = undefined
  }

  private export(): void {
    const { machine, onExport } = this.options
    if (onExport === undefined) {
      machine.say('Export is only in the full app')
      return
    }

    if (this.exporting) {
      machine.say('Still exporting…', 3)
      return
    }

    this.exporting = true
    machine.say('Exporting…', Infinity)
    Promise.resolve(onExport())
      .then((message) => {
        machine.say(message, 8)
      })
      .catch((error: unknown) => {
        machine.say(
          `Export failed: ${error instanceof Error ? error.message : String(error)}`,
          8
        )
      })
      .finally(() => {
        this.exporting = false
      })
  }

  private noteDown(char: string): void {
    const offset = noteOffset(char)
    if (offset === undefined) {
      return
    }

    const { machine } = this.options
    const note = machine.keyNote(offset)
    this.held.set(char, note)
    machine.noteDown(note, this.accents.get(char) ?? false)
  }

  private noteUp(char: string): void {
    const note = this.held.get(char)
    if (note === undefined) {
      return
    }

    this.held.delete(char)
    this.options.machine.noteUp(note)
  }

  private syncMode(): void {
    if (this.tracker.mode !== this.state.keyRelease) {
      this.set({ keyRelease: this.tracker.mode })
    }
  }

  private set(change: Partial<ControlsState>): void {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) {
      listener()
    }
  }
}
