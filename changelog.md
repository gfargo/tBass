# Changelog

## [0.3.0](https://github.com/gfargo/tBass/compare/v0.2.0...v0.3.0) (2026-12-14)


### 🌟 New Features

* play a tSampler set as the bass voice ([2bc7334](https://github.com/gfargo/tBass/commit/2bc7334dd07eaacba083d4dd4a780aa5efd134e8))

## [0.2.0](https://github.com/gfargo/tBass/compare/v0.1.0...v0.2.0) (2026-12-14)


### 🌟 New Features

* name PgUp and PgDn on the help's page line ([41a61fb](https://github.com/gfargo/tBass/commit/41a61fbc59110d34bb7cd5dcc6893239e4c5fce4))
* word the header, help and footer as the other apps do ([4395eba](https://github.com/gfargo/tBass/commit/4395eba9180d6c7277e1c689f11cbf6235b871ac))


### 🐞 Bug Fixes

* ask before \ clears a pattern ([63133ae](https://github.com/gfargo/tBass/commit/63133ae0a6b69e4c3fc87ad9b783af609ada714a))
* check settings.json values the way the flags are checked ([7bba4ca](https://github.com/gfargo/tBass/commit/7bba4caced36f4affb192662a7fa935fce87c152))
* keep hidden steps within the note range when transposing ([80ac580](https://github.com/gfargo/tBass/commit/80ac580bcd2b0bceec56de56b5a0018f50c8e791))
* keep playing smoothly while the export key saves a pattern ([7325b63](https://github.com/gfargo/tBass/commit/7325b636b5b22eb656c79f58fa0a982d8eb16f0f))
* keep the click on the beat instead of early in the audio block ([9c21cff](https://github.com/gfargo/tBass/commit/9c21cff751b76749e57fb7f56e6ec1dcb367d347))
* only glide into a note when the step slides ([53df90a](https://github.com/gfargo/tBass/commit/53df90a51fe1f7750f5db2fd8c2b563efe562681))
* play a note recorded a little early once, not again on its step ([3f05113](https://github.com/gfargo/tBass/commit/3f05113d59a10dbf0d67528f339e0ca9189155f5))


### 📝 Documentation

* describe the keys and status lines as they now read ([4821fc2](https://github.com/gfargo/tBass/commit/4821fc2e8dd95b0ab0a3033681e7b0f05479567c))
* retake the help and recording screenshots after the header and key changes ([a54d773](https://github.com/gfargo/tBass/commit/a54d7734666b2c1de0988c5d3c14078d27c400b0))
* retake the readme screenshots as SVG ([8dde5b4](https://github.com/gfargo/tBass/commit/8dde5b424b0c23d769cabe82564d29d0fd01cc50))


### ✅ Tests

* check the readme's pictures are all in media ([7eaee66](https://github.com/gfargo/tBass/commit/7eaee660f4a743391c17822760bc7501ea5065a5))


### 🚀 Performance Improvements

* redraw the screen less while the line plays ([c9f81c1](https://github.com/gfargo/tBass/commit/c9f81c15202e1010c1d91465c46675f68eefb3af))

## 0.1.0 (2026-12-14)

### 🌟 New Features

* tBass, a bass synth for the terminal: a step grid with a note, accent and slide on every step, four saved patterns, a saw or square voice through a resonant filter with five knobs to sweep while it plays, recording, swing, tap tempo, WAV and MIDI export, and `--sync` with tDrums, tPiano and tBand
