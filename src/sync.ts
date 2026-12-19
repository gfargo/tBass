import { joinSync, SyncFollower, type SyncLink } from '@gfargo/tsoundkit/sync'
import { MAX_TEMPO, MIN_TEMPO } from './engine/engine.js'
import { BEATS_PER_BAR } from './pattern.js'
import type { BassMachine } from './machine.js'

/**
The name tBass goes by among the other apps.
*/
export const SYNC_APP = 'tbass'

/**
What tBass uses of a link to the other apps: tSoundKit's `SyncLink`, or a
stand-in in the tests.
*/
export type SyncPort = Pick<
  SyncLink,
  'grid' | 'role' | 'apps' | 'now' | 'setTempo' | 'onChange' | 'close'
>

/**
Join tPiano, tDrums or tBand (`--sync`). Rejects if it can't link.
*/
export const joinOthers = async (tempo: number): Promise<SyncPort> =>
  joinSync({ app: SYNC_APP, tempo, beatsPerBar: BEATS_PER_BAR })

/**
Seconds on top of the output latency when starting on the next bar, to get
the first step rendered.
*/
const START_LEAD = 0.05

/**
Keeps the line in time with the other apps (`--sync`): play starts on the
shared grid's next bar, the bars stay on the grid's bars, and a tempo change
on either side reaches the other. tSoundKit's `SyncFollower` follows the
grid and words what happens; tBass places the bars.

Grid times are seconds on the link's clock. The engine counts frames heard
a little after they're rendered, so times go through the frame heard now:
what you hear lines up, whatever each app's output latency.
*/
export class BassSync {
  private readonly follower: SyncFollower

  constructor(
    private readonly machine: BassMachine,
    readonly link: SyncPort
  ) {
    this.follower = new SyncFollower(link, {
      self: SYNC_APP,
      name: 'tBass',
      appTempo: () => machine.bank.tempo,
      setTempo(tempo) {
        machine.setTempo(tempo, { remote: true })
      },
      range: { min: MIN_TEMPO, max: MAX_TEMPO },
      realign: () => {
        this.realign()
      },
      say(message) {
        machine.say(message)
      },
      problem(message) {
        machine.problem(message, 'sync tempo')
      },
      resolve() {
        machine.resolve('sync tempo')
      },
      changed() {
        machine.changed()
      },
    })
  }

  /**
  Whether tBass can play at the grid's tempo.
  */
  get inTime(): boolean {
    return this.follower.inTime
  }

  /**
  The engine frame heard at `time` on the link's clock.
  */
  frameAt(time: number): number {
    const { output, engine } = this.machine
    return output.heardFrame() + (time - this.link.now) * engine.sampleRate
  }

  /**
  Where play should start: the first bar of the grid that can still be
  heard on time.
  */
  startFrame(): number {
    const lead = this.machine.output.latency + START_LEAD
    return this.frameAt(this.follower.nextBar(lead))
  }

  tempoChanged(tempo: number): void {
    this.follower.tempoChanged(tempo)
  }

  status(room: number): string {
    return this.follower.status(room)
  }

  close(): void {
    this.follower.close()
  }

  /**
  Line the bars up with the grid's: the bar nearest the next step.
  */
  realign(): void {
    if (!this.machine.playing || !this.inTime) {
      return
    }

    this.machine.engine.alignBar(
      this.frameAt(this.follower.nearestLine(this.link.now, BEATS_PER_BAR))
    )
  }
}
