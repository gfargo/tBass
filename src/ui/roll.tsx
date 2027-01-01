import React from 'react'
import { PianoRoll } from '@gfargo/tsoundkit/piano-roll'
import type { BassMachine } from '../machine.js'
import { HIGHEST_NOTE, LOWEST_NOTE, noteName } from '../pattern.js'
import { PLAIN_LOUDNESS, STEP_TICKS } from '../pattern-notes.js'

type RollProps = {
  readonly machine: BassMachine
  /**
  The step being heard, while the pattern plays.
  */
  readonly playhead: number | undefined
  readonly width: number
  readonly height: number
}

/**
The pattern on tSoundKit's piano roll, in the steps' place while its notes are
edited, with the ones picked standing out.
*/
export default function Roll({ machine, playhead, width, height }: RollProps) {
  const { editor, notes } = machine
  return (
    <PianoRoll
      notes={editor.markPicked(notes.editableNotes()).map((note) => ({
        row: note.midi,
        tick: note.tick,
        length: note.length,
        accent: note.velocity > PLAIN_LOUDNESS,
        newest: true,
        ...(note.picked === true && { picked: true }),
      }))}
      label={({ low }) => noteName(low)}
      span={{ lowest: LOWEST_NOTE, highest: HIGHEST_NOTE }}
      loopTicks={notes.loopTicks}
      position={playhead === undefined ? undefined : playhead * STEP_TICKS}
      quantize="1/16"
      width={width}
      height={height}
      beatsPerBar={notes.beatsPerBar}
    />
  )
}
