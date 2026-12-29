import { clickSounds } from '@gfargo/tsoundkit/click'
import test from 'ava'
import { rms } from '@gfargo/tsoundkit/testing'
import { line } from '../bank.js'
import { BassEngine, CHANNELS, clampTempo } from '../engine/engine.js'
import { BassVoice } from '../engine/voice.js'
import { emptyPattern, noteFrequency, type Pattern } from '../pattern.js'
import { DEFAULT_SOUND, type Sound } from '../sound.js'
import { RATE } from './helpers.js'

const engineFor = (pattern: Pattern, tempo = 120) => {
  const engine = new BassEngine(RATE, () => pattern, DEFAULT_SOUND)
  engine.setTempo(tempo)
  return engine
}

const run = (engine: BassEngine, frames: number, block = 100) => {
  const out: number[] = []
  for (let done = 0; done < frames; done += block) {
    const audio = engine.render(Math.min(block, frames - done))
    for (let index = 0; index < audio.length; index += CHANNELS) {
      out.push(audio[index]!)
    }
  }

  return out
}

test('tempo stays in range and rounds to a tenth', (t) => {
  t.is(clampTempo(10), 40)
  t.is(clampTempo(500), 240)
  t.is(clampTempo(120.04), 120)
})

test('steps start a sixteenth apart, on exact frames', (t) => {
  const engine = engineFor(line('c2 c2 c2 c2'), 120)
  engine.start(0)
  run(engine, RATE)
  // 120 BPM: a sixteenth is 0.125 s, 1000 frames at 8 kHz.
  const frames = engine.started.slice(0, 6).map((start) => start.frame)
  t.deepEqual(frames, [0, 1000, 2000, 3000, 4000, 5000])
  t.deepEqual(
    engine.started.slice(0, 6).map((start) => start.index),
    [0, 1, 2, 3, 0, 1]
  )
})

test('the block size makes no difference to the sound', (t) => {
  const pattern = line('c2! d#2~ g2 . c3~ a#1')
  const small = engineFor(pattern)
  small.start(0)
  const large = engineFor(pattern)
  large.start(0)
  const a = run(small, 8000, 37)
  const b = run(large, 8000, 1024)
  t.deepEqual(a, b)
})

test('swing holds back every second step', (t) => {
  const engine = engineFor(line('c2 c2 c2 c2'), 120)
  engine.swing = 0.66
  engine.start(0)
  run(engine, 4000)
  const frames = engine.started.map((start) => start.frame)
  t.is(frames[0], 0)
  t.is(frames[1], 1000 + Math.round(0.32 * 1000))
  t.is(frames[2], 2000)
})

test('a tempo change keeps the place within the step', (t) => {
  const engine = engineFor(line('c2 c2 c2 c2'), 120)
  engine.start(0)
  run(engine, 1500)
  // Half way through the second step: half a step at 60 BPM is 1000 frames.
  engine.setTempo(60)
  run(engine, 1100)
  t.is(engine.started[2]!.frame, 2500)
})

test('the pattern-end call can switch or stop', (t) => {
  const engine = engineFor(line('c2 c2'), 120)
  let ends = 0
  engine.onPatternEnd = () => {
    ends++
    if (ends === 2) {
      engine.stop()
    }
  }

  engine.start(0)
  run(engine, 8000)
  t.is(ends, 2)
  t.false(engine.playing)
  t.is(engine.started.length, 4)
})

test('alignBar moves the grid onto a bar without losing the place', (t) => {
  const engine = engineFor(emptyPattern(16), 120)
  engine.start(0)
  run(engine, 2500)
  // Three steps in; say a bar starts 300 frames later than ours did.
  engine.alignBar(300)
  run(engine, 2000)
  const last = engine.started.at(-1)!
  t.is(last.frame % 1000, 300)
  t.is(last.index, last.count % 16)
})

test('the click lands on its beat whatever the block size', (t) => {
  // The bar's first click, wherever its sound starts.
  const lead = clickSounds(RATE).high.findIndex((sample) => sample !== 0)
  for (const block of [37, 64, 441, 2000]) {
    const engine = engineFor(emptyPattern())
    engine.click = true
    engine.start(700)
    const out = run(engine, 3000, block)
    t.is(
      out.findIndex((sample) => sample !== 0),
      700 + lead,
      `block of ${block}`
    )
  }
})

test('the bass sounds, and stays finite', (t) => {
  const engine = engineFor(line('c2! d#2~ g2 . c3~ a#1 f1! f2'))
  engine.start(0)
  const out = run(engine, 16_000)
  t.true(out.every((sample) => Number.isFinite(sample)))
  t.true(rms(out) > 0.02)
  t.true(Math.max(...out.map((sample) => Math.abs(sample))) < 1)
})

test('rests are quiet and a gate closes a note at half a step', (t) => {
  const engine = engineFor(line('c2 . . .'))
  engine.start(0)
  const out = run(engine, 4000)
  t.true(rms(out, 0, 400) > 0.02)
  t.true(rms(out, 2500, 4000) < 1e-3)
})

const brightness = (sound: Sound) => {
  const voice = new BassVoice(RATE)
  voice.sound = sound
  voice.noteOn(36, false)
  const out = new Float32Array(2000)
  voice.render(out, 0, out.length)
  // Energy in the sample-to-sample change: more when the filter is open.
  let change = 0
  for (let index = 1; index < out.length; index++) {
    change += (out[index]! - out[index - 1]!) ** 2
  }

  return change / rms(out) ** 2
}

test('turning the cutoff up makes the tone brighter', (t) => {
  const dark = brightness({ ...DEFAULT_SOUND, cutoff: 0.1, envMod: 0 })
  const bright = brightness({ ...DEFAULT_SOUND, cutoff: 0.8, envMod: 0 })
  t.true(bright > dark * 3)
})

test('the envelope opens the filter and lets it fall back', (t) => {
  const voice = new BassVoice(RATE)
  voice.sound = { ...DEFAULT_SOUND, envMod: 1, decay: 0.2 }
  voice.noteOn(36, false)
  const out = new Float32Array(4000)
  voice.render(out, 0, 10)
  const opened = voice.cutoffNow
  voice.render(out, 10, 3000)
  t.true(opened > voice.cutoffNow * 4)
})

test('a slide glides the pitch instead of starting the note again', (t) => {
  const voice = new BassVoice(RATE)
  voice.sound = DEFAULT_SOUND
  voice.noteOn(36, false)
  const out = new Float32Array(4000)
  voice.render(out, 0, 1000)
  const before = voice.cutoffNow
  voice.slideTo(48, false)
  voice.render(out, 1000, 10)
  // A fresh note would open the filter again; a slide doesn't.
  t.true(voice.cutoffNow <= before * 1.05)
})

test('a step without a slide starts on its own pitch', (t) => {
  // 120 BPM at 8 kHz: steps 1000 frames apart. The first note is still
  // ringing out when the second starts.
  const engine = engineFor(line('c2 c3'))
  engine.start(0)
  run(engine, 1000)
  t.true(engine.voice.sounding)
  run(engine, 40) // 5 ms into the second step
  const pitch = Reflect.get(engine.voice, 'frequency') as number
  t.true(Math.abs(pitch / noteFrequency(48) - 1) < 0.01)
})

test('a solo plays over the line, which sounds as it does without it', (t) => {
  const pattern = line('c2! . g2~ c3')
  const alone = engineFor(pattern)
  alone.start(0)
  const lineOnly = run(alone, 8000)
  // The same keys with nothing playing.
  const keys = engineFor(emptyPattern())
  keys.soloDown(55, false, 500)
  keys.noteUp(55, 6500)
  const soloOnly = run(keys, 8000)
  const both = engineFor(pattern)
  both.start(0)
  both.soloDown(55, false, 500)
  both.noteUp(55, 6500)
  const mixed = run(both, 8000)
  t.true(rms(soloOnly, 500, 6500) > 0.01)
  t.true(
    mixed.every(
      (value, index) =>
        Math.abs(value - lineOnly[index]! - soloOnly[index]!) < 1e-5
    )
  )
})

test('a solo note rings on when the line stops, until its key comes up', (t) => {
  const engine = engineFor(line('c2 c2 c2 c2'))
  engine.start(0)
  engine.soloDown(48, false, 0)
  run(engine, 1000)
  engine.stop()
  run(engine, 2000)
  t.false(engine.voice.sounding)
  t.true(engine.solo.sounding)
  engine.noteUp(48)
  run(engine, 2000)
  t.false(engine.solo.sounding)
})

test('a key being recorded plays in place of the line', (t) => {
  const engine = engineFor(line('c2 c2 c2 c2'))
  engine.start(0)
  engine.noteDown(48, false, 0)
  run(engine, 2500)
  engine.noteUp(48, engine.frame)
  t.is(engine.started.length, 3)
  t.true(engine.voice.sounding)
})

test('a count-in clicks each beat, with the click off, before the first step', (t) => {
  const engine = engineFor(line('c2 c2 c2 c2'), 120)
  t.false(engine.click)
  // 120 BPM: a step is 1000 frames, a beat 4000, a bar 16000.
  engine.start(0, 0, 16)
  t.is(engine.countIn, 16)
  t.deepEqual(engine.downbeat, { frame: 16_000, index: 0 })
  const out = run(engine, 20_000)
  t.is(engine.started[0]!.frame, 16_000)
  t.is(engine.downbeat, undefined)
  const { high, low } = clickSounds(RATE)
  // The first beat clicks high, the next three low, then the line plays.
  t.true(rms(out, 0, high.length) > 0.01)
  t.true(rms(out, 4000, 4000 + low.length) > 0.01)
  t.true(rms(out, 12_000, 12_000 + low.length) > 0.01)
  t.true(rms(out, 1000, 3900) < 0.001)
})
