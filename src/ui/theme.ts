import { ink, paper } from '@gfargo/tsoundkit/theme'

/**
The colours tBass draws with, in the theme tSoundKit picked as tBass
started (`theme` setting, else the terminal's background): the same
terminal colours as always on a dark background, darker ones that read on
a light one. Each app has one colour of its own for its name and keys:
tBass's is magenta.
*/
export const COLORS = {
  get brand() {
    return ink('magentaBright')
  },
  /**
  A note: white on a dark background, black on a light one.
  */
  get note() {
    return ink('whiteBright')
  },
  get accent() {
    return ink('yellowBright')
  },
  get slide() {
    return ink('cyanBright')
  },
  get playhead() {
    return ink('greenBright')
  },
  /**
  The playing step's background.
  */
  get playheadPaper() {
    return paper('greenBright')
  },
  get record() {
    return ink('red')
  },
  get knob() {
    return ink('magenta')
  },
  get filter() {
    return ink('cyan')
  },
}
