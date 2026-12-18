import {
  barSeconds,
  joinSync,
  nextBarAt,
  type SyncChange,
  type SyncLink,
} from '@gfargo/tsoundkit/sync'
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
on either side reaches the other.

Grid times are seconds on the link's clock. The engine counts frames heard
a little after they're rendered, so times go through the frame heard now:
what you hear lines up, whatever each app's output latency.
*/
export class BassSync {
  inTime = true
  private readonly stopListening: () => void
  private apps: string[]

  constructor(
    private readonly machine: BassMachine,
    readonly link: SyncPort
  ) {
    this.apps = [...link.apps]
    this.follow(link.grid.tempo)
    this.stopListening = link.onChange((change) => {
      this.changed(change)
    })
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
    return this.frameAt(nextBarAt(this.link.grid, this.link.now, lead))
  }

  tempoChanged(tempo: number): void {
    this.link.setTempo(tempo)
  }

  status(room: number): string {
    const choices = syncStatus(this.link, this.inTime)
    return choices.find((text) => text.length <= room) ?? choices.at(-1)!
  }

  close(): void {
    this.stopListening()
    this.link.close()
  }

  /**
  Line the bars up with the grid's: the bar nearest the next step.
  */
  realign(): void {
    if (!this.machine.playing || !this.inTime) {
      return
    }

    const { grid } = this.link
    const unit =
      grid.beatsPerBar === BEATS_PER_BAR ? barSeconds(grid) : 60 / grid.tempo
    const nowTime = this.link.now
    const count = Math.round((nowTime - grid.anchor) / unit)
    this.machine.engine.alignBar(this.frameAt(grid.anchor + count * unit))
  }

  private follow(tempo: number): void {
    this.machine.setTempo(tempo, { remote: true })
    const wasInTime = this.inTime
    this.inTime = Math.abs(this.machine.bank.tempo - tempo) < 0.01
    if (wasInTime && !this.inTime) {
      this.machine.problem(
        `The others play at ${Math.round(tempo)} BPM; tBass goes from 40 to 240, so it can't keep in time`,
        'sync tempo'
      )
    } else if (!wasInTime && this.inTime) {
      this.machine.resolve('sync tempo')
    }
  }

  private changed({ grid, reason, app }: SyncChange): void {
    const before = this.machine.bank.tempo
    this.follow(grid.tempo)
    this.realign()
    if (reason === 'tempo' && app !== undefined && before !== grid.tempo) {
      this.machine.say(`${app} set the tempo to ${Math.round(grid.tempo)}`)
    } else if (reason === 'leader' && this.link.role === 'leader') {
      this.machine.say('The leader quit, so tBass leads now')
    } else if (reason === 'apps') {
      const news = appsNews(this.apps, this.link.apps)
      if (news !== undefined) {
        this.machine.say(news)
      }
    }

    this.apps = [...this.link.apps]
    this.machine.changed()
  }
}

/**
The other apps: every one linked but this one.
*/
const others = (apps: readonly string[]): string[] => {
  const rest = [...apps]
  const self = rest.indexOf(SYNC_APP)
  if (self !== -1) {
    rest.splice(self, 1)
  }

  return rest
}

/**
The sync status, longest first, to pick what fits. It reads as in tPiano
and tDrums.
*/
export const syncStatus = (
  link: Pick<SyncPort, 'role' | 'apps'>,
  inTime = true
): string[] => {
  if (!inTime) {
    return ['Sync: out of time', 'Sync: off']
  }

  if (link.role === 'leader') {
    const rest = others(link.apps)
    const longest =
      rest.length === 0
        ? 'Sync: leading, no other apps yet'
        : `Sync: leading (${rest.join(', ')})`
    return [longest, 'Sync: leading', 'Sync: lead']
  }

  const leader = link.apps[0]
  return leader === undefined
    ? ['Sync: following', 'Sync: follow']
    : [`Sync: following ${leader}`, 'Sync: following', 'Sync: follow']
}

/**
Who joined or left, from the lists before and after.
*/
export const appsNews = (
  before: readonly string[],
  after: readonly string[]
): string | undefined => {
  const left = [...before]
  const joined: string[] = []
  for (const app of after) {
    const index = left.indexOf(app)
    if (index === -1) {
      joined.push(app)
    } else {
      left.splice(index, 1)
    }
  }

  if (joined.length > 0) {
    return `${joined.join(', ')} joined in time`
  }

  if (left.length > 0) {
    return `${left.join(', ')} left`
  }

  return undefined
}
