import { ConfirmTwice } from '@gfargo/tsoundkit/confirm'
import { midiButton } from '@gfargo/tsoundkit/jam'
import { KeyTracker, type InputMode } from '@gfargo/tsoundkit/key-tracker'
import { KEY_RELEASE_TEXT } from '@gfargo/tsoundkit/ink'
import { normalizeKey, splitKeys, type KeyPress } from '@gfargo/tsoundkit/keys'
import type { MidiInputEvent } from '@gfargo/tsoundkit/midi-input'
import { SetPicker, type SetPickerState } from '@gfargo/tsoundkit/sample-sets'
import { playKey } from '@gfargo/tsoundkit/scales'
import { tooSmallAllows } from '@gfargo/tsoundkit/too-small'
import type { Key } from 'ink'
import type { BassMachine } from '../machine.js'
import { midiAction } from '../midi.js'
import { clampNote, isEmpty } from '../pattern.js'
import { PREVIEW_LEVEL } from '../samples.js'
import {
  KNOB_BIG_STEP,
  KNOB_INFO,
  knobText,
  KNOB_STEP,
  KNOBS,
  SAMPLE_MODES,
  type SampleMode,
} from '../sound.js'
import {
  CHORDS_KEY,
  DOUBLE_KEY,
  KEYS,
  noteOffset,
  EDIT_KEY,
  sharedAction,
  SONG_KEYS,
  STEP_ENTRY_KEY,
} from './keys.js'

/**
The press a question waits for: \ for clearing the pattern, Shift+7 for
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
The sample set picker, while it's open: tSoundKit's, as every app has it.
*/
export type PickerState = SetPickerState<SampleMode>

/**
The keys, besides Esc, that close the picker: the one that opens it.
*/
const PICKER_CLOSE_KEYS = ['`']

/**
What a held key does only once while the roll is up: the rest repeats.
*/
const ONCE_WHILE_EDITING: ReadonlySet<string> = new Set([
  'delete',
  'backspace',
  'escape',
  'return',
  'tab',
  'i',
])

const isEditKey = (press: KeyPress): boolean =>
  press.ctrl && !press.meta && press.char === EDIT_KEY

/**
How long after tBass is back from the shell a MIDI keyboard is left out, in
ms: what was played meanwhile all arrives then.
*/
const WAKE_MS = 250

export type ControlsState = {
  readonly showHelp: boolean
  readonly keyRelease: InputMode
  readonly picker: PickerState | undefined
}

export type ControlsOptions = {
  readonly machine: BassMachine
  readonly onExport?: () => string | Promise<string>
  readonly onQuit?: () => void
  /**
  Suspend to the shell. Resolves once tBass is back.
  */
  readonly onSuspend?: () => void | Promise<void>
  /**
  A knob on a MIDI controller turned: its name and where it is now.
  */
  readonly onKnob?: (device: string, name: string, value: string) => void
}

const lastOf = <T>(items: Iterable<T>): T | undefined => {
  let last: T | undefined
  for (const item of items) {
    last = item
  }

  return last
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
  The note each held key started, a MIDI keyboard's keys among them, and
  whether Shift was down.
  */
  private readonly held = new Map<string, number>()
  /**
  The held keys that are a MIDI keyboard's, which the tracker doesn't know.
  */
  private readonly midiKeys = new Set<string>()
  private readonly accents = new Map<string, boolean>()
  private exporting = false
  /**
  Suspended, or only just back.
  */
  private asleep = false
  private wakeTimer: ReturnType<typeof setTimeout> | undefined
  /**
  A change that waits for its key to be pressed again: \ to clear the
  pattern, Shift+7 the song, or Shift and a number to copy over a pattern
  with notes. The question lapses after a few seconds or on any other key,
  and a held key's auto-repeat never answers it.
  */
  private readonly confirmer: ConfirmTwice
  /**
  The sample set picker: its sets, its keys and the previews it plays as
  it moves, levelled as each set plays once it's loaded and kept for when
  it moves back.
  */
  private readonly picker: SetPicker<SampleMode>
  /**
  The set the keys were last asked to play from the picker, and its mode.
  */
  private marked: string | undefined

  constructor(private readonly options: ControlsOptions) {
    const { machine } = options
    this.confirmer = new ConfirmTwice({
      onCancel({ message }) {
        if (machine.message === message) {
          machine.say(undefined)
        }
      },
    })
    this.picker = new SetPicker<SampleMode>({
      directory: machine.sampleFolder,
      sampleRate: machine.engine.sampleRate,
      ...PREVIEW_LEVEL,
      modes: SAMPLE_MODES,
      closeKeys: PICKER_CLOSE_KEYS,
      list: { first: 'instrument' },
      onChange: (picker) => {
        this.set({ picker })
        this.hearMarked(picker)
      },
      preview(sound) {
        machine.preview(sound)
      },
    })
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
    clearTimeout(this.wakeTimer)
    this.confirmer.dispose()
    this.picker.close()
    this.releaseKeys()
    this.tracker.dispose()
    this.listeners.clear()
  }

  /**
  Ink's `useInput` arguments. Keys that reached the app in one read, as a
  chord or while a frame was drawing, are taken one at a time.
  */
  handleInput(
    input: string,
    key: Key,
    { tooSmall = false }: { tooSmall?: boolean } = {}
  ): void {
    for (const [each, flags] of splitKeys(input, key)) {
      // While the window is too small only Ctrl+C, Ctrl+Z, Esc and
      // releases act: nothing changes out of sight.
      if (tooSmall && !tooSmallAllows(each, flags, KEYS)) {
        continue
      }

      this.handle(normalizeKey(each, flags))
    }
  }

  /**
  A MIDI keyboard's key or knob. Its notes take the note keys' way, so they
  are heard and recorded the same. While the help is open or the window is
  too small they still sound, but write nothing, and its knobs do nothing:
  nothing changes out of sight.
  */
  handleMidi(
    event: MidiInputEvent,
    { tooSmall = false }: { tooSmall?: boolean } = {}
  ): void {
    // A controller's button calls off a question, as any other key does.
    if (midiButton(event) !== undefined) {
      this.confirmer.key(undefined)
      return
    }

    const action = midiAction(event)
    // What was played while tBass was suspended arrives all at once when it
    // is back, and would be written into the pattern.
    if (
      action === undefined ||
      (this.asleep && action.type !== 'release' && action.type !== 'bend')
    ) {
      return
    }

    const outOfSight = tooSmall || this.state.showHelp
    switch (action.type) {
      case 'play': {
        this.confirmer.key(undefined)
        this.midiKeys.add(action.key)
        this.startNote(action.key, action.note, action.accent, outOfSight)
        break
      }

      case 'release': {
        this.midiKeys.delete(action.key)
        this.noteUp(action.key)
        break
      }

      case 'bend': {
        this.options.machine.bend(action.semitones)
        break
      }

      case 'knob': {
        if (!outOfSight && this.state.picker === undefined) {
          this.options.machine.setKnob(action.knob, action.value)
          if (event.type === 'control') {
            this.options.onKnob?.(
              event.device,
              KNOB_INFO[action.knob].label,
              knobText(action.knob, action.value)
            )
          }
        }

        break
      }
    }
  }

  /**
  One key press, repeat or release.
  */
  handle(press: KeyPress): void {
    const { machine } = this.options
    // Every key first: any other key calls off a question waiting.
    this.confirmer.key(askKey(press), press.type)

    if (isEditKey(press)) {
      if (
        (press.type === undefined || press.type === 'press') &&
        !this.state.showHelp &&
        this.state.picker === undefined
      ) {
        machine.editNotes()
      }

      return
    }

    if (this.editKey(press)) {
      return
    }

    const offset = press.ctrl || press.meta ? undefined : noteOffset(press.char)
    // A key's release always reaches the tracker, so a note held while the
    // help opens still ends when the key is let go. With the sample set
    // picker open the notes still play, as tDrums's pads do, but write
    // nothing.
    if (
      offset !== undefined &&
      (press.type === 'release' || !this.state.showHelp)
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
      this.pickerKey(press, shared)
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

  /**
  While the roll is up, its keys come before what they do otherwise. The ones
  that turn knobs, play and work the transport go on as ever.
  */
  private editKey(press: KeyPress): boolean {
    const { machine } = this.options
    if (
      !machine.editor.active ||
      this.state.showHelp ||
      this.state.picker !== undefined ||
      press.type === 'release' ||
      press.ctrl ||
      press.meta
    ) {
      return false
    }

    if (
      press.type === 'repeat' &&
      ONCE_WHILE_EDITING.has(press.name ?? press.char)
    ) {
      return true
    }

    return machine.editKey(press)
  }

  private other(press: KeyPress): void {
    const { machine } = this.options
    if (/^[1-4]$/v.test(press.char)) {
      const slot = Number(press.char) - 1
      if (press.shift) {
        this.copyTo(slot, press)
      } else {
        machine.selectPattern(slot)
      }

      return
    }

    switch (press.char) {
      case CHORDS_KEY: {
        if (!press.shift) {
          machine.toggleChords()
        }

        break
      }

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

      case DOUBLE_KEY: {
        if (!press.shift) {
          machine.doublePattern()
        }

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
          this.clearSong(press)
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
  The keys play the set marked in the picker (the machine reads it off the
  main thread), or the sound as it is once the picker has closed. Asked
  again only when the mark or the way it plays has moved.
  */
  private hearMarked(picker: PickerState | undefined): void {
    const name = picker?.sets[picker.index]?.name
    const mode = picker?.mode ?? SAMPLE_MODES[0]
    const marked = name === undefined ? undefined : `${name}\0${mode}`
    if (marked === this.marked) {
      return
    }

    this.marked = marked
    this.options.machine.hearSet(name, mode)
  }

  /**
  Open the sample set picker on the set playing now, played the way it
  plays. With no sets saved it says where it looked.
  */
  private openPicker(): void {
    const chosen = this.options.machine.bank.sound.sample
    this.picker.open(
      chosen === undefined ? {} : { current: chosen.set, mode: chosen.mode }
    )
  }

  /**
  A key while the picker is open: tSoundKit's picker keys (↑ ↓ hear a set,
  Tab pitched or keys, Enter plays it, Esc or ` closes), and Ctrl+C and
  Ctrl+Z still quit and suspend.
  */
  private pickerKey(
    press: KeyPress,
    shared: ReturnType<typeof sharedAction>
  ): void {
    if (shared === 'quit' || shared === 'suspend') {
      this.shared(shared, press)
      return
    }

    const step = this.picker.key(press)
    if (step.kind === 'choose') {
      this.choose(step.set.name, step.mode ?? SAMPLE_MODES[0])
    }
  }

  /**
  Load the set chosen in the picker and close it, or mark it with why it
  couldn't be loaded and keep the picker open for another.
  */
  private choose(name: string, mode: SampleMode): void {
    const problem = this.options.machine.pickSampleSet(name, mode)
    if (problem === undefined) {
      this.picker.close()
    } else {
      this.picker.failed(name, problem)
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

      case 'bringBack': {
        machine.bringBack()
        break
      }

      case 'clear': {
        this.clear(press)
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

      case 'sampleSets': {
        this.openPicker()
        break
      }

      case 'help': {
        this.set({ showHelp: true })
        break
      }

      case 'silence': {
        this.releaseKeys()
        machine.silence()
        break
      }

      case 'suspend': {
        this.releaseKeys()
        void this.suspend()
        break
      }

      case 'quit': {
        this.releaseKeys()
        this.options.onQuit?.()
        break
      }

      // None is in tBass: it has no layers and no snap to a grid.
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
  private clear(press: KeyPress): void {
    const { machine } = this.options
    const slot = machine.bank.current + 1
    if (isEmpty(machine.pattern)) {
      this.confirmer.cancel()
      machine.say(`Pattern ${slot} is empty already`)
      return
    }

    this.confirm(
      'clear',
      String.raw`Press \ again to clear pattern ${slot}`,
      () => {
        machine.clearPattern()
      },
      press
    )
  }

  /**
  Shift+7 clears the song on its second press, as \ does the pattern.
  */
  private clearSong(press: KeyPress): void {
    const { machine } = this.options
    if (machine.bank.song.length === 0) {
      this.confirmer.cancel()
      machine.clearSong()
      return
    }

    const again = `Press Shift+${SONG_KEYS.play} again to clear the song`
    this.confirm(
      'clearSong',
      again,
      () => {
        machine.clearSong()
      },
      press
    )
  }

  /**
  Shift and a number copy this pattern there: at once over an empty
  pattern, on a second press over one with notes.
  */
  private copyTo(slot: number, press: KeyPress): void {
    const { machine } = this.options
    const target = machine.bank.patterns[slot]
    if (
      target === undefined ||
      slot === machine.bank.current ||
      isEmpty(target)
    ) {
      this.confirmer.cancel()
      machine.copyPatternTo(slot)
      return
    }

    this.confirm(
      `copy${slot}`,
      `Press Shift+${slot + 1} again to copy over pattern ${slot + 1}`,
      () => {
        machine.copyPatternTo(slot)
      },
      press
    )
  }

  /**
  Ask `message` on the first press of `key`, and do `change` on the second
  within a few seconds.
  */
  private confirm(
    key: string,
    message: string,
    change: () => void,
    press: KeyPress
  ): void {
    if (this.confirmer.ask(key, message, change, press.type) === 'asked') {
      this.options.machine.say(message)
    }
  }

  private export(): void {
    const { machine, onExport } = this.options
    if (onExport === undefined) {
      machine.say('Export is only in the full app')
      return
    }

    if (this.exporting) {
      machine.say('Still exporting…')
      return
    }

    this.exporting = true
    machine.say('Exporting…')
    Promise.resolve(onExport())
      .then((message) => {
        machine.resolve('export')
        machine.say(message)
      })
      .catch((error: unknown) => {
        machine.problem(
          `Export failed: ${error instanceof Error ? error.message : String(error)}`,
          'export'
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

    this.startNote(
      char,
      this.options.machine.keyNote(offset),
      this.accents.get(char) ?? false
    )
  }

  /**
  Play a note, or in a key the nearest one in it, until `key` comes up. With the sample set picker open, or
  `onlyHear`, it sounds and writes nothing.
  */
  private startNote(
    key: string,
    played: number,
    accent: boolean,
    onlyHear = false
  ): void {
    const { machine } = this.options
    const note = clampNote(playKey.fit(played))
    this.held.set(key, note)
    if (onlyHear || this.state.picker !== undefined) {
      machine.hearNote(note, accent)
    } else {
      machine.noteDown(note, accent)
    }
  }

  /**
  A key came up. The same note held on another key, of the computer's or a
  MIDI keyboard's, goes on.
  */
  private noteUp(key: string): void {
    const note = this.held.get(key)
    if (note === undefined) {
      return
    }

    const isNewest = lastOf(this.held.keys()) === key
    this.held.delete(key)
    if (new Set(this.held.values()).has(note)) {
      return
    }

    // The key held before this one takes over again.
    const before = lastOf(this.held.values())
    if (
      isNewest &&
      before !== undefined &&
      this.state.picker === undefined &&
      !this.state.showHelp
    ) {
      this.options.machine.noteBack(before)
    }

    this.options.machine.noteUp(note)
  }

  /**
  Suspend, and leave a MIDI keyboard out until what it sent meanwhile has
  come in.
  */
  private async suspend(): Promise<void> {
    clearTimeout(this.wakeTimer)
    this.asleep = true
    await this.options.onSuspend?.()
    this.wakeTimer = setTimeout(() => {
      this.asleep = false
    }, WAKE_MS)
    this.wakeTimer.unref()
  }

  /**
  Let go of every key held, a MIDI keyboard's too.
  */
  private releaseKeys(): void {
    this.tracker.releaseAll()
    for (const key of this.midiKeys) {
      this.noteUp(key)
    }

    this.midiKeys.clear()
  }

  private syncMode(): void {
    if (this.tracker.mode === this.state.keyRelease) {
      return
    }

    this.set({ keyRelease: this.tracker.mode })
    // Said once, as a notice, not kept in the header.
    if (this.tracker.mode === 'estimated') {
      this.options.machine.messages.notice(KEY_RELEASE_TEXT.estimated, {
        once: 'releases',
        short: 'Key releases estimated here (see ? help)',
      })
    }
  }

  private set(change: Partial<ControlsState>): void {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) {
      listener()
    }
  }
}
