# tBass 🎸

[![npm](https://img.shields.io/npm/v/@gfargo/tbass)](https://www.npmjs.com/package/@gfargo/tbass)
[![Node.js 22+](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Built with Ink](https://img.shields.io/badge/built%20with-Ink-7c3aed)](https://github.com/vadimdemedes/ink)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A bass synth for your terminal, built with TypeScript, React and [Ink](https://github.com/vadimdemedes/ink).

Write a bass line on a step grid, with a pitch, an accent and a slide on every step, then sweep the filter while it plays. tBass makes its own sound, so there's nothing to download, and it plays in time with tDrums, tPiano, tBand, tSynth and tFx.

![tBass playing a pattern while the cutoff is swept up, the resonance turned up, and the cutoff swept back down](media/tbass-sweep.gif)

- **A step grid** of up to 64 steps, with a note, an accent and a slide on each one, and four saved patterns
- **A song** that chains the patterns in the order you pick and loops it
- **Chords** of up to six notes on a step, when you turn them on, played or typed in
- **A piano roll** for the pattern: pick notes, then transpose, move, copy, lengthen or remove them
- **A voice** made for bass: a saw or square wave through a resonant four-pole filter, with its own envelope, accent and glide
- **Your own sounds** as the voice: a sample set cut in [tSampler](https://github.com/gfargo/tSampler), pitched to every note and played through the same filter
- **Five knobs** to turn while it plays: cutoff, resonance, envelope amount, decay and drive, and five starter sounds to begin from
- **MIDI keyboards**: plug one in and play, with accents when you strike hard and its knobs on the filter
- **Recording** that puts the notes you play on the step you heard
- **Swing, tap tempo and a click**, with tap and click on `0` and `5`, as in tPiano and tBand
- **WAV and MIDI export**, from inside the app or the command line
- **Plays in time with tDrums, tPiano, tBand, tSynth and tFx** with `--sync`

## Install

tBass needs Node.js 22 or newer.

```bash
npx @gfargo/tbass
# or
npm install --global @gfargo/tbass
tbass
```

For the best sound, install [SoX](https://sourceforge.net/projects/sox/) (`brew install sox`, `apt install sox` or `winget install sox`). See [Sound](#sound).

When a newer version is out, tBass says so once a day and prints the command that updates it when you quit. It never updates by itself. `TSOUNDKIT_UPDATES=off` turns this off, and `npx @gfargo/tmusic update off` does it for good, in every app.

## Playing

Notes sit on the bottom two letter rows, laid out like a piano: `Z` is C, `S` is C♯, `X` is D, up to `M` for B. Hold `Shift` for an accent. `[` and `]` move the keys an octave down or up. While the line is stopped, notes only play, as in the other apps; to write them into the pattern, record them or use [step entry](#step-entry).

![The main screen: the step grid, the shape of the line, and the five knobs](media/tbass-main.svg)

| Keys                          | What they do                                                            |
| ----------------------------- | ----------------------------------------------------------------------- |
| `Z S X D C V G B H N J M`     | Play a note (`Shift`: accent)                                           |
| `[` `]`                       | Octave down / up                                                        |
| `Space`                       | Play or stop the pattern                                                |
| `Enter`                       | Record what you play into the pattern                                   |
| `-` `=` (`Shift`: ±5) / `0`   | Tempo down, up / tap the tempo                                          |
| `F` / `5`                     | Swing / click                                                           |
| `1`–`4` / `Shift+1`–`4`       | Switch pattern when this one ends / copy this one there                 |
| `6` / `^` (`Shift+6`)         | Add this pattern to the song / take the last one off                    |
| `7` / `&` (`Shift+7`)         | Play the song or one pattern / clear the song (press twice)             |
| `←` `→` (`Shift`: a beat)     | Move the cursor                                                         |
| `↑` `↓` (`Shift`: octave)     | Change the step's pitch                                                 |
| `.` / `,` / `;`               | Step on or off / accent / slide                                         |
| `K`                           | Chords on or off: keys held together play together                      |
| `Ctrl+E`                      | Edit the pattern on the piano roll                                      |
| `'`                           | Step entry on or off: notes write at the cursor                         |
| `L` / `Shift+L`               | Longer / shorter pattern (1 to 64 steps)                                |
| `8`                           | Double the pattern: the line plays twice, with the second one to change |
| `<` `>`                       | Turn the pattern a step earlier / later                                 |
| `{` `}`                       | Transpose the pattern a semitone                                        |
| `Backspace`                   | Take back the last change                                               |
| `Ctrl+Y`                      | Bring back what `Backspace` took back                                   |
| `\`                           | Clear the pattern (press twice)                                         |
| `Q W` `E R` `T Y` `U I` `O P` | Turn a knob down / up (hold to sweep, `Shift`: further)                 |
| `A` / `Shift+A`               | Saw, square or sample wave / next starter sound                         |
| `` ` ``                       | Pick a sample set to play                                               |
| `9`                           | Export the pattern (or the song) as WAV and MIDI                        |
| `?` (or `/`)                  | Show or hide the help (`↑` `↓` or `Page Up` `Page Down`: its pages)     |
| `Esc`                         | Silence everything and hide the messages, or close the help             |
| `Ctrl+Z`                      | Suspend to the shell (`fg` brings it back)                              |
| `Ctrl+C`                      | Quit (your patterns are saved)                                          |

The keys tBass shares with [tDrums](https://github.com/gfargo/tDrums), [tPiano](https://github.com/gfargo/tPiano) and [tBand](https://github.com/gfargo/tBand) come from one key map in [tSoundKit](https://github.com/gfargo/tSoundKit), so `Space`, `Enter`, `Backspace`, `Ctrl+Y`, `-` `=`, `0`, `\`, `?`, `Esc` and `Ctrl+Z` are on the same keys in each. `` ` `` opens the same sample set picker as in tPiano, tDrums and tBand. `5` (the click) and `9` (export) are too, with one exception: tDrums has its click on `B`, as its `5` picks a pattern. tBand's own keys that would clash sit on the same key with `Shift`: the scale on `(`, the piano roll on `~`. A few keys work differently: `Backspace` takes back any change, not just the last note; `9` writes WAV and MIDI, as in tDrums; `\` asks to be pressed again before it clears, as in tPiano and tBand; and `/` opens the help too, as in tPiano and tDrums.

`Backspace` takes back the last change, newest first: a note, a step's accent or slide, or a change to the whole pattern, such as clearing it, copying another over it, transposing it, turning it, doubling it or changing its length. It keeps the last 50 changes (`--undo` changes how many). `Ctrl+Y` brings back what `Backspace` took back, the last one taken back first, and each press brings back one more; once you change the pattern again, what was taken back before stays gone. Before `\` clears a pattern, `Shift+7` clears the song, or `Shift+1`–`4` copies over a pattern with notes in it, the message line asks you to press the key again. The question goes after three seconds or at any other key, and holding the key down never answers it. A clear can be taken back like any other change: `Backspace` brings back what `\` or `Shift+7` cleared, and `Ctrl+Y` clears it again. Taking back a change to a pattern you aren't looking at goes to that pattern while the line is stopped, and names it while the line plays.

`Shift+1`–`4` copies the pattern you're on to another and stays where you are, so what's playing and song mode carry on.

### MIDI keyboards

The [MIDI guide](https://music.griffen.codes/docs/tbass/midi) has every control in tables, and [what a Launchkey MK3 does](https://music.griffen.codes/docs/midi/launchkey-mk3). To get your controller's pads and knobs supported, [request it](https://music.griffen.codes/midi#request).

Plug in a MIDI keyboard, before or after you start tBass, and play: the header names it (`midi: KeyStep 37`). Its keys do what the note keys do, so they are heard, recorded and written in [step entry](#step-entry) the same way, whatever octave `[` and `]` are on.

- **Accents**: tBass knows only plain and accented notes. A key struck harder than velocity 100 (of 127) is an accent, as `Shift` is.
- **Range**: steps hold notes from E0 to C5. A key past either end plays the same note in the nearest octave that fits, so C6 on a big keyboard plays C5.
- **One note at a time, or chords**: tBass starts as the basses it's after do, with one note at a time. A new key takes over from the one held, starting its note afresh, and letting go of it glides back to the key still held under it. Hold a low note and tap others over it for a trill. Press `K` to play [chords](#chords) instead.
- **Knobs**: on a controller tBass knows, such as a Launchkey, MPK mini or MiniLab, the first five knobs turn the five on the screen, in the same order from the left: cutoff, resonance, env mod, decay and drive. On any other, the controller numbers MIDI sets aside for a filter work: 74 is the cutoff and 71 the resonance. A knob on the screen jumps to where yours is when you turn it.
- **Drum pads** are left out, so they don't sound as bass notes. On a device tBass doesn't know, that means notes on MIDI channel 10; put a keyboard set to it on another channel.
- **The pitch wheel** bends the note you hold up to two semitones each way. The line stays on pitch, and the bend isn't recorded.
- **The buttons** work the line on a controller tBass knows by name, such as a Launchkey: Play, Stop, Record (as `Enter`) and Loop, which stops recording and lets the line play on. Holding Loop doubles the pattern, as `8` does, and holding track right copies the pattern into the next empty one and goes on with the copy. Where it has them, Click and Undo do what `5` and `Backspace` do, holding Undo clears the pattern, up and down change the starter sound, ▶ (scene launch) plays from the top and Stop Solo Mute turns the sound off and on. Quantise does nothing, as notes always land on steps.
- **Faders**: The first fader is how loud tBass plays, and its header says `vol 64%` until it is full again. In a jam each app has a fader of its own, in the order they were started, and the ninth is all of them.
- Other knobs, the mod wheel and the sustain pedal do nothing.

With the sample set list or the help open, or the window too small, its keys still sound but write nothing, and its knobs do nothing. Notes end when you let go, even in a terminal that doesn't report key releases. `Esc` stops a note still held, and so does pulling the keyboard out. What you play while tBass is suspended (`Ctrl+Z`) is left out.

In a jam started by [tMusic](https://github.com/gfargo/tMusic) one controller plays every app in turn: Device Select and Device Lock pick which, or the track buttons on one without those, and the header says `midi: on tsynth` while it plays another. Stop twice stops them all. To do the same by hand, start each app with `--sync`: it takes turns by itself, and its fader works all the time. `--midi auto:all` plays it always, whichever app is picked.

Capture MIDI keeps what you just played, though nothing was recording: the notes of the last time round go into the line, and Undo takes them all back.

On a Launchkey MK3 the other buttons work inside the app. The track buttons go through the patterns, which change as the one playing comes round, and Up and Down through the sounds.

On a Novation Launchkey MK3, the screen says what tBass is doing, and a knob's name and setting as you turn it. The keyboard goes back to normal when the app quits. To leave it alone, such as for a DAW, run `tmusic lights off`, or put `{"midiLights": false}` in the `settings.json` of the `tsoundkit` config folder, beside tBass's own.

tBass listens to every MIDI device unless you choose: `--midi keystep` listens only to devices with that in their name, and `--midi off` to none. After a colon you can pick parts of the device, from `keys`, `pads`, `knobs`, `faders` and `buttons`: `--midi auto:keys` leaves the knobs alone, so another app can have them, and `--midi auto:keys+pads+knobs` plays the pads as notes too. Keep the choice as `midi` in your [settings file](#settings). If a device by that name isn't there, tBass says so, and connects once it's plugged in.

MIDI comes from [`@julusian/midi`](https://github.com/Julusian/node-midi), a native module that npm installs where it can. Where it can't, tBass plays without MIDI. On Linux it needs ALSA's sequencer (`/dev/snd/seq`; `sudo modprobe snd-seq` if it's missing).

### Writing a line

With the pattern stopped:

1. Clear it with `\` (press it twice), or pick an empty pattern with `1`–`4`.
2. Move to a step with `←` `→` (`Shift`: a beat at a time).
3. Set its pitch with `↑` `↓` (`Shift`: an octave). That turns the step on and plays the note. Or press `'` for [step entry](#step-entry) and type notes with `Z`–`M`: each goes in at the cursor and the cursor moves on, so a line can be typed straight in.
4. Press `.` to turn a step on or off, `,` to accent it and `;` to slide from it into the next note.
5. Press `Space` to hear it, and turn the knobs while it plays.

### A longer line

A pattern starts with 16 steps, one bar, and holds up to 64. Press `8` to double it: the line you have is copied after itself and the cursor goes to the copy, so you can change how the second time round ends. Press it again for four bars. It works while the line plays, and sounds the same until you change something. On a controller such as a Launchkey, hold Loop.

`L` and `Shift+L` make the pattern longer or shorter a step at a time. Steps past the end are kept, so a pattern made shorter and then longer again still has them.

### Chords

Press `K` and keys held together play together, up to six at once; the header says `chords`. Press `K` again for one note at a time, where a new key takes over and letting go glides back. tBass remembers which you were on.

With chords on:

- Recording adds the keys you hold to what the step already plays, so you can also build a chord up over a few rounds. A chord struck together is one change for `Backspace` to take back.
- [Step entry](#step-entry) puts keys held together on one step. The first key goes in and the cursor moves on, and any more you press before letting go join it.
- `↑` and `↓` move the whole chord, and so do `{` and `}`.

On the grid a step with a chord shows its lowest note and a `+`, and the line under it names the rest: `step 1: C2 E2 G2 (C major)`. A slide between chords holds the notes they share and glides the others, lowest to lowest. Every note has a filter of its own, and a chord is turned down to be about as loud as one note.

### The piano roll

Press `Ctrl+E` to see the pattern on a piano roll, a row for each note, and change it there. It's the same editor as in tPiano, tSynth and tBand.

| Keys                         | What they do                           |
| ---------------------------- | -------------------------------------- |
| `←` `→` (`Shift`: pick more) | Pick the note before / after           |
| `Tab`                        | Pick every note, or go back to one     |
| `↑` `↓` (`Shift`: octave)    | Move them up / down a semitone         |
| `,` `.`                      | Move them a step earlier / later       |
| `[` `]`                      | Shorten / lengthen them by half a step |
| `{` `}`                      | Take their accent off / accent them    |
| `I`                          | Copy them to right after themselves    |
| `Delete`                     | Remove them                            |
| `U` / `Y`                    | Take back a change / bring it back     |
| `Esc`, `Enter` or `Ctrl+E`   | Back to the steps                      |

To transpose the whole line, press `Tab` and then `↑` or `↓`. A note held to the end of a step slides into the next one, and one let go halfway doesn't, so lengthening a note to a whole step is how to write a slide here.

### Soloing over the line

While the line plays and recording is off, the note keys and a MIDI keyboard play over it, on a voice of their own with the same sound and knobs. The line goes on under your solo, and nothing you play is written. While recording, a key takes the line's place instead, as each step holds one note. With [chords](#chords) on it joins the line.

### Held notes

A key held while you record goes into the line for as long as you hold it: each step it lasts into gets the same note, joined to the one before by a slide, which holds the sound rather than striking it again. A quick tap is one step. `Backspace` takes the whole note back, and `;` on any step cuts it there. What you play over the line and then capture keeps its length too.

### The grid

Each step shows its note, with `!` under it for an accent and `~` for a slide. An accented step plays louder and opens the filter further, and accents close together build on each other. A slide glides into the next note and holds the note under it, so two notes in a row become one bending note. The playing step is lit in green, and the cursor is in reverse video. In a window too small for every step, the grid shows as many rows as fit around the cursor, or the playing step while it plays, and says which steps are out of sight, such as `steps 25–32 ↓`.

Under the grid, a strip draws the line's shape: how high each note is, with accents in yellow. Each step's block sits under its cell in the grid, and a slide joins its note to the next one. When the grid takes more than one row, the strip is one column a step, with a space between beats.

An empty pattern says so under its first row: press `'` while it's stopped and type notes with `Z`–`M`, and each one goes in at the cursor, or press `Enter` to record.

### Step entry

Press `'` while the line is stopped to write notes one step at a time. The header says `■ step entry`, and each note key writes its note on the step under the cursor and moves the cursor on, with `Shift` for an accent. The step keeps its slide. The message line says what went where (`E2 on step 2, Backspace takes back`), and `Backspace` takes it back. `←` `→` skip a step. Press `'` again to stop writing; playing the line ends step entry too.

### Recording

Press `Enter` to record. From a stop, tBass counts you in with a bar of clicks first, as tDrums and tPiano do, even with the click off: the header shows `● REC  count-in 4`, counting down the beats, and recording starts on the downbeat. Press `Enter` again during the count-in to call it off. `--count-in 2` makes it two bars, and `--count-in 0` starts at once. Pressed while the pattern plays, `Enter` records at once, with no count-in. Notes you play land on the step you heard them on, with your accents, and a note played just before the downbeat lands on the first step. `Backspace` takes back the last change, recorded or typed, up to the last 50 (`--undo` changes how many).

![Recording a line into pattern 4](media/tbass-recording.svg)

### Songs

A song plays your patterns in the order you pick, then starts again from the top. Go to a pattern and press `6` to add it to the end of the song; the same pattern can go in more than once, up to 32 in all. `Shift+6` (`^`) takes the last one off, and `Shift+7` (`&`) clears the song after asking.

Press `7` for song mode: the header shows `song`, and the song after the pattern numbers shows which of its patterns is playing. While playing, the song starts when the pattern playing ends; stopped, `Space` plays it from the top. Picking a pattern with `1`–`4`, or `7` again, goes back to looping one pattern. The song is saved with your patterns, and `9` in song mode exports the song.

### Sound

The five knobs shape one voice:

- **Cutoff** sets where the filter closes, from 40 Hz to 8 kHz.
- **Resonance** makes the filter ring at the cutoff. Near the top it sings.
- **Env mod** is how far each note opens the filter above the cutoff.
- **Decay** is how fast the filter falls back, from 50 ms to 2 s.
- **Drive** pushes the voice into a soft clip.

Hold a knob's key to sweep it while the pattern plays. The bars show where each knob sits, and the cutoff bar marks where the filter is right now as notes open it. The sound is saved with your patterns.

`Shift+A` steps through five starter sounds, each a wave and a setting for every knob, to start from or to get back to:

| Sound   | What it is                                                       |
| ------- | ---------------------------------------------------------------- |
| Default | The sound tBass starts with: a saw with some resonance and drive |
| Sub     | A deep, round square wave with the filter nearly closed          |
| Acid    | A saw with high resonance and a big envelope, to squelch         |
| Pluck   | A short, bright attack that closes fast                          |
| Square  | A hollow square wave, more open                                  |

Once you turn a knob or change the wave, the sound is your own, and the next `Shift+A` goes back to Default. Your own sound waits after Square, so pressing on round brings it back until you quit. The starter in use shows beside the waves when the window is wide enough. A sample set you picked stays picked, for `A` to come back to.

### Sample sets

The voice can play a sound of your own in place of its saw or square wave: a sample set you recorded and cut in [tSampler](https://github.com/gfargo/tSampler). Press `` ` `` to list the sets, made to play as notes first, with how many slices each has and the notes they sound at. This is the same picker as in tPiano and tDrums. `↑` `↓` pick one, `Tab` chooses how it plays (`Shift+Tab` back), `Enter` loads it, and `Esc` or `` ` `` closes the list. The note keys still play while the list is open, with the set marked in the list; they write nothing. A set is read on a thread of its own, so the keys play the sound you have now until the marked set is ready, and moving on cancels a read that hasn't finished:

- **Pitched** (the default) bends a slice up or down to every note. A set with slices at several notes uses the nearest one for each note, and a set with no notes plays its first slice as if it were C4. Notes more than three octaves from every slice stay silent.
- **Keys** puts each slice on a note of its own, at its own pitch: the first on C2 (the `Z` key at the starting octave), the next on C♯2 and so on. Notes with no slice stay silent.

Each move to a set in the list plays its first slice once, for up to two seconds, as loud as a note of the set plays once it's loaded, so you hear a set before you load it. The last few sets heard are kept, so moving back to one plays it at once, and the last two sets marked are kept for the keys too. A set that can't be heard or loaded is marked in the list with why, and the list stays open for another.

The set plays through the same filter, envelope, accent and drive as the oscillator, so the knobs shape it the same way. A slide bends the sound playing into the next note without starting it again (in keys mode it moves to the next note's slice). The step line says when the set doesn't reach the note under the cursor.

`A` then goes saw, square, sample. The set's name is saved with the sound, and tBass loads it again when it starts; if it has gone, the bass plays saw and says so. WAV export plays the set too. Sets are read from tSoundKit's shared slices folder (`~/.config/tsoundkit/slices` on Linux), or from `TSOUNDKIT_SLICES_DIR` when that is set to an absolute path.

Press `?` at any time for the full list of keys. In a small window the list goes on over more pages: `↑` `↓` or `Page Up` `Page Down` turn them, and no other key acts behind the help. The help's last page also lists any problem still standing, such as no sound player.

The message line under the steps says what just happened, and fades after a few seconds; playing notes leaves it be. A problem (no sound, a save that failed, a sample set that won't load) is marked `!` and stays until you press `Esc` or it clears. The header shows only what is out of the ordinary: the swing when it isn't 50%, the click when it's on, `sound: off` when you chose `--output none`, `sound: no player` when no player is installed (the message line then says which to install for your system), `sound: failed` when the player stopped and none could take over, and `→ tFx` with its look while tFx plays tBass through its effects.

tBass needs at least 46×20; anything smaller shows a note asking for more room, and only `Esc`, `Ctrl+Z` and `Ctrl+C` act until the window is big enough.

![The tBass help screen, with the keys grouped into Play, Pattern, Sound and App](media/tbass-help.svg)

## Playing in a key

`--key "D celtic"` keeps what you play in one scale: a key next to it plays the nearest note in it, so whatever you play goes with the instrument beside you. Name a scale (`"Am"`, `"E dorian"`, `"G minor pentatonic"`, `"D kurd"`), an instrument (`"C harmonica"`, `"C harmonica 2nd"` for one played in 2nd position, `"D whistle"`, `"C kalimba"`), or the notes themselves, the main one first (`"D3 A3 C4 D4 E4 F4 G4"`). The header shows the key.

In a jam, [tMusic](https://github.com/gfargo/tMusic) sets it for every app at once: `tmusic key "D celtic"`, also while the jam plays, and `tmusic key off`.

## Options

```text
--tempo, -t      Tempo in BPM
--pattern, -p    Pattern to start on, or to export, 1-4
--bank           Where patterns are saved
--output         Sound output to use: pacat, aplay, sox, ffplay, ..., or none
--stream         Custom command that plays raw audio from stdin
--latency        Output latency in seconds, to line up recorded notes
--undo           Changes Backspace can take back, 0-1000 (default 50)
--count-in       Bars of clicks before recording starts, 0-2 (default 1)
--sync           Play in time with tPiano, tDrums, tBand or tSynth running with --sync in another terminal
--key            Keep what you play in a scale: a key next to it plays the nearest note in it. A scale such as "D celtic" or "Am", an instrument such as "C harmonica" or "D whistle", or its notes, as in "D E F G A C"
--midi           MIDI keyboards to play from: auto (default: every one plugged in, now or later), off, or part of a device's name, such as --midi keystep; and which parts of it, such as auto:keys or keystep:keys+knobs. In a jam (--sync) it plays only while it's the app picked with the device or track buttons, as auto:active+active-knobs does; auto:all plays it always
--no-fx          Don't send to tFx (sends only while tFx is running)
--calibrate      Measure how late your sound plays before you start: tap Space along to four bars of clicks, and Enter saves the result as your latency setting, Esc skips
--loops          With export: how many times to play the pattern or song, 1-64 (default 1)
--song           With export: write the song instead of the pattern
--force          With export: replace the file if it already exists
```

Your four patterns, the song, the tempo, the swing and the sound, with the name of the sample set it plays, are saved to `patterns.json` in your config folder (`~/.config/tbass` on Linux, `~/Library/Application Support/tbass` on macOS, `%APPDATA%\tbass` on Windows) whenever you change them. If the file can't be read, tBass copies it aside as `patterns.broken-<date>-<time>.json` (an earlier copy is never replaced), says so, and starts with the starter patterns. If the file is there but can't be read at all (no permission, a folder in its place) or can't be copied aside, tBass starts with the starter patterns and doesn't save over it. A save that fails shows its problem until a later save works. Your `settings.json` is treated the same way when tBass or `--calibrate` writes to it: a file that can't be read is kept as `settings.broken-<date>-<time>.json` before the new one is written.

### Settings

To skip typing the same flags every time, put them in `settings.json` in the same folder:

```json
{
  "output": "sox",
  "latency": 0.062,
  "playerBuffer": 2,
  "exportFolder": "~/Music",
  "theme": "light",
  "keys": { "record": "Ctrl+R", "playStop": ["Space", "Ctrl+P"] }
}
```

| Key            | Same as      | Value                                                                                                                                                                                                              |
| -------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `output`       | `--output`   | A player name, or `none`                                                                                                                                                                                           |
| `stream`       | `--stream`   | A command that plays raw audio from stdin                                                                                                                                                                          |
| `latency`      | `--latency`  | Output latency in seconds (`--calibrate` measures and saves it)                                                                                                                                                    |
| `playerBuffer` |              | Makes the sound player's buffer 1 to 4 times its own size (default 1): `2` doubles it, and the delay it adds, for fewer dropouts on a slow or busy machine. ffplay has no buffer to set, so it stays as it is      |
| `keys`         |              | Moves shared actions to other keys, see [Moving the keys](#moving-the-keys)                                                                                                                                        |
| `undo`         | `--undo`     | Changes `Backspace` can take back, 0 to 1000                                                                                                                                                                       |
| `countIn`      | `--count-in` | Bars of clicks before recording from a stop, 0 to 2                                                                                                                                                                |
| `exportFolder` |              | Where the export key and `tbass export` with no file name save (the folder you started in unless set; made if it isn't there). `~` is your home folder, and a relative path starts from the settings file's folder |
| `midi`         | `--midi`     | The [MIDI keyboards](#midi-keyboards) to play from: `auto` (the default) for all, `off` for none, or part of a device's name, with the parts to use after a colon, such as `auto:keys`                             |
| `theme`        |              | `auto` (the default) reads your terminal's background; `dark` or `light` picks the colours                                                                                                                         |

Every key is optional, and a flag typed on the command line wins over the file. tDrums, tPiano and tBand read the same `output`, `stream`, `latency`, `playerBuffer` and `keys` keys from their own folders. A mistake in the file is shown as a notice when tBass starts, and the setting keeps its default.

#### Moving the keys

`keys` maps an action's name to a key, or to a list of keys, written as the help writes them: `Enter`, `Space`, `Esc`, `Tab`, `Backspace`, `Delete`, an arrow (`Up` or `↑`), or a letter, digit or symbol, with `Ctrl+`, `Alt+` or `Shift+` in front.

```json
{
  "keys": {
    "record": "Ctrl+R",
    "playStop": ["Space", "Ctrl+P"],
    "help": "Ctrl+H"
  }
}
```

These actions can be moved: `record`, `playStop`, `takeBackNote` (`Backspace`), `bringBack` (`Ctrl+Y`), `clear`, `tempoDown`, `tempoUp`, `tapTempo`, `click`, `exportMidi`, `sampleSets`, `help` and `silence` (`Esc`). The footer, the help and the messages show the keys you chose. What can't be moved:

- `quit` stays on `Ctrl+C` and `suspend` on `Ctrl+Z`, and no other action can take them.
- tBass's own keys, the notes, knobs, pattern, song and step keys among them, stay where they are, and a shared action can't be moved onto one: `"record": "z"` is turned down because `z` plays a note, and `r` is a knob.
- `F1` to `F12`, `Home`, `End` and `Insert` can't be told apart by the terminal library tBass reads keys through, and `PgUp` and `PgDn` turn the help's pages.
- `tempoDown` and `tempoUp` can't be put on a key that needs `Shift` (such as `+` or `?`), because `Shift` with them changes the tempo by 5. Pick the key's unshifted form.
- A key another action already has is turned down, unless you move that action too (two can swap).
- tBass has no layers or grid, so `takeBackLayer`, `quantize` and `snapLoop` don't exist here.

A key that can't be used is a notice when tBass starts, naming both actions, and the action keeps its own key. `tbass --help` lists the keys as you set them.

### Exporting

```bash
tbass export line.wav             # render the current pattern
tbass export line.wav --loops 4   # play it four times
tbass export line.mid             # a MIDI track for your DAW
tbass export line.wav --pattern 2 # pattern 2 rather than the current one
tbass export song.wav --song      # the song, once through
tbass export                      # a new .wav in your exportFolder
```

The MIDI file uses General MIDI's synth bass, with accents as louder notes and slides as notes that run into the next one. Export writes `.wav` or `.mid` files only, and won't replace a file that's already there unless you add `--force`. The `9` key never replaces a file either: if one has appeared under its new name in the moment since the name was picked, it says `<file> is there already; nothing was saved`. With no file name, `tbass export` (or `tbass export --song`) writes a new `tbass-pattern-<n>-<time>.wav` (or `tbass-song-<time>.wav`) in the `exportFolder` setting's folder (made if it isn't there), or in the folder you're in if it isn't set. A path you type wins, and a relative one starts from the folder you're in. `9` inside tBass writes both files to the same place, with a new name each time. The WAV is rendered and written in slices, so the line keeps playing and the message line shows how far it has got (`Writing tbass-pattern-1-<time>.wav… 40%`), and the file only appears once it is whole. A WAV can be at most 20 minutes long: a longer export (a long song with many `--loops`) is refused up front with `Too long for a WAV file: 25 minutes, and the most is 20; nothing was saved`.

### Playing with tDrums, tPiano, tBand, tSynth and tFx

Start tBass with `--sync`, and [tDrums](https://github.com/gfargo/tDrums), [tPiano](https://github.com/gfargo/tPiano), [tBand](https://github.com/gfargo/tBand), [tSynth](https://github.com/gfargo/tSynth) or [tFx](https://github.com/gfargo/tFx) with `--sync` in another terminal, and they play on one beat:

```bash
tdrums --sync   # in one terminal
tbass --sync    # in another
```

The first app you start leads and the others follow its tempo. Pressing `Space` waits for the next bar of the shared beat, so your line starts on a bar line with the drums. Until then the header counts down the beats, such as `starts on the next bar, in 3 beats`. A tempo change in any app reaches all of them. The header says how the link stands, such as `sync: leading (tdrums)` or `sync: following tdrums`. It shortens when the window is narrow (`sync: leading (2 apps)`, then `sync: following`, then `sync: follow`), and says `sync: leading, no other apps yet` while you're alone, `sync: joining` while it links and `sync: out of time` when the others play at a tempo tBass can't (40 to 240 BPM). tBass says when another app sets the tempo (`tDrums set the tempo to 120 BPM`), when an app joins or leaves, and when it leads because the leader quit. The apps link on the same computer, for the same user.

You can play two of them: start tBass again in another terminal and it is `tBass 2`, on its screen, in the other apps and in tFx, and keeps its own patterns, in `patterns-2.json`. With `--bank` it plays the file you name, so give each its own. Each takes the lowest free number as it starts, so the one you start first is always plain tBass.

### Playing through tFx

Run [tFx](https://github.com/gfargo/tFx) in another terminal, and tBass's sound goes through its reverb and echo:

```bash
npx @gfargo/tfx   # in one terminal
tbass             # in another
```

Nothing changes while tFx isn't running; tBass plays as it always did, and starts sending as soon as tFx is up. `--no-fx` turns sending off.

## Key releases and your terminal

tBass uses the [kitty keyboard protocol](https://sw.kovidgoyal.net/kitty/keyboard-protocol/) to learn when you let go of a note, so a held note sounds as long as you hold it. kitty, Ghostty, foot, Alacritty, WezTerm (with `enable_kitty_keyboard = true`), iTerm2 3.5 or newer, Windows Terminal 1.25 or newer and VS Code's terminal report releases. Everywhere else, every note still plays; tBass estimates the release from your keyboard's auto-repeat, and says so once on the message line.

tBass reads your terminal's background as it starts and picks colours that read on it: on a light background the notes are black, not white. Set `theme` in your [settings](#settings) to `dark` or `light` to choose. Set `NO_COLOR` to draw without colors. The playing step then shows in reverse video and the cursor is underlined.

## Sound

tBass mixes its own audio and streams it to one long-running player, so every step lands on time. It looks for one of these on your `PATH`:

- `pacat` (PulseAudio and PipeWire) or `aplay` (ALSA) on Linux
- `play` from SoX, or `ffplay`, anywhere

With none of them, tBass still runs and keeps time, says so when it starts, and the header says `sound: no player`.

To use another player, pass a command that reads raw 16-bit little-endian audio from stdin:

```bash
tbass --stream "pacat --raw --format=s16le --rate={rate} --channels={channels}"
```

If recorded notes land a little late, measure your output's delay with `--calibrate` (below), or set it yourself with `--latency 0.05` or as `latency` in your [settings file](#settings).

### Measuring the latency

Every player takes a moment to play what it's sent, and tBass allows for that when it places the notes you record. Its guess for each player is usually close, but Bluetooth headphones and some sound setups play later, so notes you play in time can land on the step after. To measure your own setup, start tBass with `--calibrate`:

```bash
tbass --calibrate
```

It plays four bars of clicks at 90 BPM, about ten seconds. Find the beat during the first bar, then tap `Space` on each click of the other three. tBass shows how late your sound plays. Press `Enter` to save it as `latency` in your settings file (keeping everything else there as it was) and start as usual, `R` to measure again, or `Esc` to start without saving it. If fewer than eight taps land near a click, or they're too uneven to trust, it says so and saves nothing; press `R` to try again. `Ctrl+C` quits. On later starts, a `--latency` typed on the command line still wins over the saved value.

## Development

```bash
yarn install
yarn build        # compile to dist
yarn dev          # recompile on change
yarn test         # build, then run the tests
yarn lint         # prettier and xo
yarn screenshots  # retake the readme's screenshots (needs tmux; ffmpeg for the GIF)
```

- `src/pattern.ts` holds patterns and the edits on them; `src/bank.ts` saves and loads them.
- `src/engine` is the sound: `voice.ts` is the bass voice and `engine.ts` is the sequencer, which renders every note on its exact sample.
- `src/samples.ts` loads sample sets for the voice to play, and says how loud the picker plays them. The picker itself is tSoundKit's.
- `src/midi.ts` says what each key and knob of a MIDI keyboard does.
- `src/machine.ts` is the bass machine itself, with no UI: the Ink app in `src/ui` only renders its state and sends it keys.
- Key press and release, the shared key map, settings, sync, MIDI keyboards, sample sets, WAV and MIDI come from [tSoundKit](https://github.com/gfargo/tSoundKit).
- `scripts/scenes.mjs` lists the screenshots: `yarn screenshots` (tSoundKit's `tsoundkit-shots`) retakes the pictures in `media` from the built app, in tmux, with the starter patterns and nothing from your home folder. `yarn screenshots tbass-help` retakes just one, and `yarn screenshots --help` says how scenes are written.

## Releasing

Releases are made by [release-please](https://github.com/googleapis/release-please) from [Conventional Commits](https://www.conventionalcommits.org/) on `main`. It keeps a release pull request open that bumps the version and updates `changelog.md`. Merging that pull request tags the release and stages it on npm from GitHub Actions, with provenance. It goes live once a maintainer approves it under Staged Packages on npmjs.com.

## License

MIT © gfargo
