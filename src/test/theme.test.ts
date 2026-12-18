import test from 'ava'
import { currentTheme, setTheme } from '@gfargo/tsoundkit/theme'
import { COLORS } from '../ui/theme.js'

test.serial('notes read on a light background', (t) => {
  const before = currentTheme()
  setTheme('dark')
  t.is(COLORS.note, 'whiteBright')
  t.is(COLORS.brand, 'magentaBright')
  setTheme('light')
  // White notes vanish on white: they turn black, and every colour darkens.
  t.is(COLORS.note, 'black')
  t.not(COLORS.accent, 'yellowBright')
  t.not(COLORS.playheadPaper, 'greenBright')
  setTheme(before)
})
