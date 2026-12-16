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
import {
  noteOffset,
  PICKER_KEY,
  sharedAction,
  SONG_KEYS,
  STEP_ENTRY_KEY,
} from './keys.js'

/**
The press a question waits for: \ for clearing the pattern, ~ for
clearing the song, or Shift and a number for copying over that pattern.
*/
const askKey = (press: KeyPress): string | undefined => {
  if (sharedAction(press) === 'clear') {
    return 'clear'
  }

  if (press.char === SONG_KEYS.play && press.shift && !press.ctrl) {
    return 'clearSong'
  }

  return press.shift && /^[1-4]$/v.test(press.char)
    ? `copy${Number(press.char) - 1}`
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
  A change that waits for its key to be pressed again: \ to clear the
  pattern, or Shift and a number to copy over a pattern with notes. `key`
  names the press it waits for; `message` is the line asking for it.
  */
  private ask: { key: string; message: string } | undefined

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
      this.ask !== undefined &&
      press.type !== 'release' &&
      press.type !== 'repeat' &&
      askKey(press) !== this.ask.key
    ) {
      this.cancelAsk()
    }

    const offset = press.ctrl || press.meta ? undefined : noteOffset(press.char)
    // A key's release always reaches the tracker, so a note held while the
    // picker or the help opens still ends when the key is let go.
    if (
      offset !== undefined &&
      (press.type === 'release' ||
        (!this.state.showHelp && this.state.picker === undefined))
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
        this.copyTo(slot)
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

      case STEP_ENTRY_KEY: {
        machine.toggleStepEntry()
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
        if (press.shift) {
          machine.nextStarterSound()
        } else {
          machine.toggleWave()
        }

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
  A key while the picker is open: ↑ ↓ pick a set and play a little of it,
  ← → pitched or keys, Enter plays it, Esc or K closes.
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
      const index = (((picker.index + by) % length) + length) % length
      this.set({ picker: { ...picker, index } })
      machine.previewSampleSet(picker.sets[index]!.name)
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
      this.closePicker()
      machine.pickSampleSet(picker.sets[picker.index]!.name, picker.mode)
    } else if (shared === 'silence' || press.char === PICKER_KEY) {
      this.closePicker()
    }
  }

  /**
  Close the picker, and stop the set it was playing.
  */
  private closePicker(): void {
    this.set({ picker: undefined })
    this.options.machine.stopPreview()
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

      case 'bringBack': {
        machine.bringBack()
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
      case 'quantize':
      case 'snapLoop': {
        break
      }
    }
  }

  /**
  \ clears the pattern on its second press, as in tPiano and tBand.
  */
  private clear(): void {
    const { machine } = this.options
    const slot = machine.bank.current + 1
    if (isEmpty(machine.pattern)) {
      this.ask = undefined
      machine.say(`Pattern ${slot} is empty already`)
      return
    }

    this.confirm(
      'clear',
      String.raw`Press \ again to clear pattern ${slot}`,
      () => {
        machine.clearPattern()
      }
    )
  }

  /**
  ~ clears the song on its second press, as \ does the pattern.
  */
  private clearSong(): void {
    const { machine } = this.options
    if (machine.bank.song.length === 0) {
      this.ask = undefined
      machine.clearSong()
      return
    }

    this.confirm('clearSong', 'Press ~ again to clear the song', () => {
      machine.clearSong()
    })
  }

  /**
  Shift and a number copy this pattern there: at once over an empty
  pattern, on a second press over one with notes.
  */
  private copyTo(slot: number): void {
    const { machine } = this.options
    const target = machine.bank.patterns[slot]
    if (
      target === undefined ||
      slot === machine.bank.current ||
      isEmpty(target)
    ) {
      machine.copyPatternTo(slot)
      return
    }

    this.confirm(
      `copy${slot}`,
      `Press Shift+${slot + 1} again to copy over pattern ${slot + 1}`,
      () => {
        machine.copyPatternTo(slot)
      }
    )
  }

  /**
  Do `change` if this is the second press of `key` while its question still
  shows, else ask for it.
  */
  private confirm(key: string, message: string, change: () => void): void {
    const { machine } = this.options
    if (this.ask?.key === key && machine.message === this.ask.message) {
      this.ask = undefined
      change()
      return
    }

    this.ask = { key, message }
    machine.say(message)
  }

  private cancelAsk(): void {
    const { machine } = this.options
    if (machine.message === this.ask?.message) {
      machine.say(undefined)
    }

    this.ask = undefined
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
