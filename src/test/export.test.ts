import { decodeMidi } from '@gfargo/tsoundkit/midi'
import { encodeWav } from '@gfargo/tsoundkit/wav'
import { wavLengthProblem } from '@gfargo/tsoundkit/wav-export'
import test from 'ava'
import { createBank, line } from '../bank.js'
import {
  chainNotes,
  EXPORT_RATE,
  exportOrder,
  exportSeconds,
  exportFormat,
  midiNotes,
  patternToMidi,
  patternToWav,
  patternToWavInSlices,
  renderPattern,
} from '../export.js'

const readMidi = (bytes: Uint8Array) => {
  const midi = decodeMidi(bytes)
  return { ...midi, notes: midi.tracks.flatMap((track) => track.notes) }
}

const bankWith = (text: string, swing = 0.5) => {
  const base = createBank()
  return {
    ...base,
    patterns: [line(text), ...base.patterns.slice(1)],
    current: 0,
    tempo: 120,
    swing,
  }
}

test('export names: .wav and .mid only', (t) => {
  t.is(exportFormat('a.wav'), 'wav')
  t.is(exportFormat('a.MID'), 'mid')
  t.is(exportFormat('a.midi'), 'mid')
  t.is(exportFormat('a.mp3'), undefined)
})

test('the MIDI holds each note, accents louder and slides overlapping', (t) => {
  const midi = readMidi(patternToMidi(bankWith('c2! d#2~ g2 .'), { loops: 2 }))
  t.is(midi.tempo, 120)
  t.is(midi.notes.length, 6)
  const [first, second, third] = midi.notes
  t.is(first!.note, 36)
  t.true(first!.velocity > second!.velocity)
  // The slide runs into G, so the two overlap.
  t.true(second!.tick + second!.duration > third!.tick)
  t.true(first!.tick + first!.duration < second!.tick)
  // Each pass is four steps of a quarter beat.
  t.is(midi.notes[3]!.tick - first!.tick, midi.ticksPerBeat)
})

test('swing moves the second step of each pair in the MIDI too', (t) => {
  const notes = midiNotes(line('c2 c2 c2 c2'), 0.66)
  t.true(notes[1]!.tick - notes[0]!.tick > notes[2]!.tick - notes[1]!.tick)
})

test('the WAV is the pattern once through and a short tail', (t) => {
  const bank = bankWith('c2! d#2~ g2 . c3 . a#1 .')
  const audio = renderPattern(bank, { loops: 2 })
  // Eight sixteenths at 120 BPM is a second; twice through, plus the tail.
  const seconds = audio.length / 2 / EXPORT_RATE
  t.true(seconds > 2 && seconds < 3)
  t.true(
    audio.every((sample) => Number.isFinite(sample) && Math.abs(sample) <= 1)
  )
  const wav = patternToWav(bank)
  t.is(new TextDecoder().decode(wav.subarray(0, 4)), 'RIFF')
})

test('the WAV starts on the first note, with the limiter delay taken out', (t) => {
  const audio = renderPattern(bankWith('c2!'))
  let first = 0
  while (Math.abs(audio[first * 2]!) < 1e-4) {
    first++
  }

  t.true(first < EXPORT_RATE * 0.005)
})

test('the WAV made a slice at a time is the same file, with pauses', async (t) => {
  const bank = { ...bankWith('c2! d#2~ g2 . c3 . a#1 .', 0.6), tempo: 97 }
  const once = patternToWav(bank, { loops: 2 })
  // Encoded in slices, the file is what encoding in one go makes.
  t.deepEqual(
    once,
    encodeWav(renderPattern(bank, { loops: 2 }), EXPORT_RATE, 2)
  )
  let pauses = 0
  const sliced = await patternToWavInSlices(bank, {
    loops: 2,
    async pause() {
      pauses++
    },
  })
  t.deepEqual(sliced, once)
  // Two and a half seconds of audio, rendered then encoded a fifth of a
  // second at a time.
  t.true(pauses > 20)
})

test('a song exports its patterns in order, then the loops', (t) => {
  const base = createBank()
  const bank = {
    ...base,
    patterns: [
      line('c2 . . .'),
      line('e2 . . . . . . .'),
      ...base.patterns.slice(2),
    ],
    tempo: 120,
    swing: 0.5,
    song: [0, 1, 0],
  }
  t.deepEqual(
    exportOrder(bank, { chain: bank.song, loops: 2 }).map(
      (pattern) => pattern.length
    ),
    [4, 8, 4, 4, 8, 4]
  )
  const midi = readMidi(patternToMidi(bank, { chain: bank.song }))
  t.deepEqual(
    midi.notes.map((note) => note.note),
    [36, 40, 36]
  )
  // The second C comes after four steps of C and eight of E.
  t.is(midi.notes[2]!.tick, midi.ticksPerBeat * 3)
  t.deepEqual(
    chainNotes(exportOrder(bank, { chain: bank.song }), 0.5).map(
      (note) => note.tick
    ),
    midi.notes.map((note) => note.tick)
  )
  // Sixteen steps at 120 BPM is two seconds, plus the tail.
  const audio = renderPattern(bank, { chain: bank.song })
  const seconds = audio.length / 2 / EXPORT_RATE
  t.true(seconds > 2 && seconds < 3)
})

test('the length of the WAV is known before it is rendered', (t) => {
  const bank = { ...bankWith('c2! d#2~ g2 . c3 . a#1 .'), tempo: 120 }
  const seconds = exportSeconds(bank, { loops: 2 })
  const rendered = renderPattern(bank, { loops: 2 }).length / 2 / EXPORT_RATE
  t.true(Math.abs(seconds - rendered) < 0.01)
})

test('a long export says it is too long before any work is done', (t) => {
  const bank = { ...bankWith('c2! d#2~ g2 . c3 . a#1 .'), tempo: 40 }
  const chain = Array.from({ length: 32 }, () => 0)
  t.regex(
    wavLengthProblem(exportSeconds(bank, { loops: 64, chain })) ?? '',
    /Too long for a WAV file/v
  )
  t.is(wavLengthProblem(exportSeconds(bank, { loops: 2 })), undefined)
})
