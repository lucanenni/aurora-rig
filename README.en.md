<div align="center">

<img src="docs/img/logo.png" width="112" alt="Aurora RIG">

# Aurora RIG

[🇧🇷 Português](README.md) · 🇺🇸 **English** · [🇪🇸 Español](README.es.md) · [🇮🇹 Italiano](README.it.md)

**Free editor for the CUVAVE / M-VAVE CUBE Baby pedals.**<br>
Tweak the knobs live, build your pedalboard on screen, switch tones from the keyboard on stage
and record your own cabinets (IR), all over the USB cable.

[![Download for Windows](https://img.shields.io/badge/Download-Windows-2b2f36?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)
[![Download for macOS](https://img.shields.io/badge/Download-macOS-2b2f36?style=for-the-badge&logo=apple&logoColor=white)](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)
[![Download for Linux](https://img.shields.io/badge/Download-Linux-2b2f36?style=for-the-badge&logo=linux&logoColor=white)](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)

[![Version](https://img.shields.io/github/v/release/lucasrmonteiro07/aurora-rig?label=version&color=4af0b0)](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)
[![MIT License](https://img.shields.io/badge/license-MIT-4af0b0)](LICENSE)

<img src="docs/img/en/editor.png" alt="Aurora RIG editor with the CUBE Baby knobs" width="900">

</div>

## What it does

The official CubeSuite saves presets. Aurora RIG does that and turns the CUBE Baby into a rig that you build and play
from the screen:

| | |
|---|---|
| **Live editor** | The 10 knobs and the 3 footswitches on screen: a tap turns a block on or off, and holding switches it only while held. Every change plays on the pedal right away, before you save. The app connects by itself when the pedal is turned on and recognizes the version (Guitar, Bass or Acoustic) from the pedal itself. |
| **Pedalboard** | Drag a drive, a modulation and an echo onto the board and pick the cabinet: the whole set becomes the preset. The board follows the signal order (prepare, create the sound, add space). When you pick one, each pedal shows what it does and the values it sets on the knobs, and each cabinet shows its curve and its sound in words. |
| **Classics** | 66 pedals with their own look (30 for guitar, 23 for bass and 13 for acoustic) that bring the tone close to a famous sound, with **Compare** before and after, a tip on when to use each type of drive, search and favorites. |
| **Stage** | Scenes to switch tones by clicking or with keys you choose, without stepping on the pedal. A **MIDI foot controller** connected to the computer (USB or Bluetooth) can also switch scenes, go to the next one and turn on CLICK and PAD: Program 1, 2, 3… already call scenes 1, 2, 3, and any switch (Program Change, CC or note) can be taught. Controllers that emulate a keyboard work too. The **setlist** stores the songs for the service or the gig, each with its own scenes, tempo, time signature and key: when you change songs, CLICK and PAD change together. |
| **Library** | 84 ready-made tones in 16 styles (jazz, blues, MPB and bossa, worship, sertanejo, funk, metal…) plus your own, with search, favorites and export to a file. Each tone becomes a **short code** to send in a message; whoever receives it pastes it into the Library. The 9 **tone guides** (worship from clean to drive, sustain rock, Marshall with mid boost, 80s clean, Texas blues, grunge, dotted delay, country and metal) give you the tip, the pickup and the pedal order, show what the CUBE already does and build the same chain on the Pedalboard with one click. For acoustic, **Famous acoustics** brings 13 guides, one for each well-known acoustic (Martin, Taylor, Gibson, Yamaha, Takamine, Ovation style, nylon classical and viola caipira). |
| **Cabinets (IR)** | Replace the IR of cabinets 1 to 8 with your own `.wav` or with one of the 22 cabinets in the library (12 for guitar and 10 for bass, drawn in 3D), adjusting the microphone (distance, position on the cone and room). On Acoustic, the library becomes the **Acoustic body library**: 13 bodies of well-known acoustics. Listen on the pedal before saving; the original stays stored. **Capture your cabinet**: with a microphone in front of your amp, the app plays a sweep and turns the response into an IR. **Use NAM capture** (in testing): open a `.nam` file and the app turns its tone into a cabinet and, on Guitar, suggests the closest amp and GAIN. It's an approximation: the distortion is still the CUBE's own. |
| **Practice** | Seven pedals on screen: the tuner (guitar, acoustic and bass with 4, 5 and 6 strings) listens to the pedal's audio input and shows the signal level, with a CLIP warning; the metronome has a tempo knob, tap, time signatures and a CLICK switch on Stage; the recorder keeps two takes (A and B) of the pedal's sound so you can compare tones without stopping and download them as WAV; the practice player plays a song from the computer slower without changing the pitch, looping an A–B section; the **pad** plays a keyboard background in all 12 keys (Warm, Ethereal, Strings and Soft organ sounds; open, major, minor or sus2 chord), with brightness, space, shimmer and movement, changing key without a cut and with a PAD switch on Stage; it can play through the computer or through the pedal itself (USB), together with the guitar in the headphones and on the mixer, and then it goes through the pedal's delay and reverb. The **looper** records layers of 1, 2, 4 or 8 bars in the metronome's tempo. On the metronome, **Delay in time** sets the Guitar delay's TIME from the tempo (quarter note, dotted eighth…), after a by-ear calibration. In the practice player, **I want this sound** listens to the section of the song and suggests a cabinet, EQ and drive as a starting point. The **pitch** (in testing) creates a higher or lower note on the computer, from two octaves down to two up, fixed or only while you hold (Whammy), and sends it back through the pedal's USB together with the original sound. |
| **Backup** | The pedal's bank is saved when you connect and before every write. Undo and redo for preset edits. |
| **New version** | Once a day the app checks GitHub for a new version and lets you know (it only reads the releases page; it sends nothing). |
| **Android** | The same screen opens in Chrome on Android at [lucasrmonteiro07.github.io/aurora-rig](https://lucasrmonteiro07.github.io/aurora-rig/) and can be installed as an app (menu → Install app). Connect the pedal with a USB-C OTG cable. iPhone and iPad don't work: Safari has no Web MIDI. |
| **Languages** | Português, English, Español and Italiano: pick one at the top right (PT, EN, ES, IT). The first time, the app uses your system language. |
| **Diagnostics** | On the MIDI log tab, **Copy diagnostics** gathers the app version, the system, the pedal and the latest messages to paste into a problem report (it doesn't include your tones). |

It works on all three versions of the CUBE Baby: **Guitar**, **Bass** and **Acoustic (AC)**. With the pedal on, the app picks the version by itself and locks the selector to it; without the pedal, the selector at the top switches the whole panel
(knobs, colors, pedals, tones and tunings). Without the pedal, the **Simulate** button lets you explore everything.

<table>
<tr>
<td width="50%"><img src="docs/img/en/pedaleira.png" alt="Pedalboard tab"><br><b>Pedalboard:</b> the classics on the board become the preset, live.</td>
<td width="50%"><img src="docs/img/en/gabinetes.png" alt="Cabinets tab"><br><b>Cabinets:</b> 22 cabinets to listen to and save to the pedal.</td>
</tr>
<tr>
<td width="50%"><img src="docs/img/en/biblioteca.png" alt="Library tab with the tone guides"><br><b>Tone guides:</b> the full recipe and the chain built on the Pedalboard in one click.</td>
<td width="50%"><img src="docs/img/en/palco.png" alt="Stage tab"><br><b>Stage:</b> each switch is a scene; CLICK and PAD turn on the metronome and the pad.</td>
</tr>
<tr>
<td colspan="2" align="center"><img src="docs/img/en/celular.png" alt="Phone screen with the pedals as rows, one pedal open and AURORA PITCH" width="760"><br><b>On the phone:</b> pedals as rows that open on tap, with presets and navigation at the bottom.</td>
</tr>
<tr>
<td colspan="2" align="center"><img src="docs/img/en/ensaio.png" alt="Practice tab with tuner, metronome, recorder, looper, practice player, pad and pitch" width="520"><br><b>Practice:</b> tuner, metronome, A/B recorder, looper, song practice player, ambient pad and pitch (in testing).</td>
</tr>
</table>

## Install

Download the file for your system from **[Releases](https://github.com/lucasrmonteiro07/aurora-rig/releases/latest)**.

<details open>
<summary><b>Windows 10 and 11</b></summary>

1. Download `AuroraRIG.exe`.
2. Open it. The app uses Microsoft Edge WebView2, which already comes with Windows.

If Windows shows "Windows protected your PC", click **More info → Run anyway**
(the app doesn't have a paid Microsoft signature).

</details>

<details>
<summary><b>macOS 11 or newer</b></summary>

1. Download `AuroraRIG-macOS-AppleSilicon.zip` (M1, M2, M3… Macs) or `AuroraRIG-macOS-Intel.zip`.
2. Unzip it and drag **AuroraRIG** to **Applications**.
3. Have **Google Chrome**, **Microsoft Edge** or **Brave** installed. The app opens in its own window of one of
   them, because Safari doesn't have the Web MIDI that the pedal uses.

The first time, macOS blocks it, because the app isn't signed by Apple. Open **System Settings →
Privacy & Security** and click **Open Anyway**. If it says "is damaged", run this in Terminal:

```sh
xattr -dr com.apple.quarantine /Applications/AuroraRIG.app
```

</details>

<details>
<summary><b>Linux</b></summary>

1. Download `AuroraRIG-Linux-x64.tar.gz` (most PCs) or `AuroraRIG-Linux-arm64.tar.gz`.
2. Unpack it and run the installer, which creates the menu shortcut (no sudo):

   ```sh
   tar xzf AuroraRIG-Linux-x64.tar.gz
   ./AuroraRIG/instalar.sh
   ```

3. Have **Google Chrome**, **Chromium**, **Microsoft Edge** or **Brave** installed. To use another one:
   `AURORA_NAVEGADOR=/path/to/browser aurora-rig`.

To remove it: `./AuroraRIG/desinstalar.sh` (your tones stay in `~/.config/AuroraRIG`).

</details>

## Getting started

1. Close CubeSuite and any other program that uses the pedal's MIDI.
2. Plug the CUBE Baby into USB, open Aurora RIG and click **Connect**. The app recognizes the pedal's version and,
   from then on, connects by itself when it opens and when you plug in the cable.
   On macOS and Linux the browser asks for permission to use MIDI devices: accept.
3. Move the knobs: the sound changes right away, but it's gone when you turn the pedal off.
4. Like it? **Save to pedal** writes presets A, B and C (the app stores a backup first).
5. On the **Backup** tab, click **Full backup** and keep the file: it holds your presets and the 8 cabinets.

> **Before replacing the first IR:** on the **Cabinets** tab, click **Read the 8 from the pedal** and then
> **Backup and factory → Download the originals**. That way the factory cabinets are kept in a file of your own, as well as in the app.

| Shortcut | Windows and Linux | macOS |
|---|---|---|
| Save to pedal | <kbd>Ctrl</kbd>+<kbd>S</kbd> | <kbd>⌘</kbd>+<kbd>S</kbd> |
| Undo / redo | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> | <kbd>⌘</kbd>+<kbd>Z</kbd> / <kbd>⌘</kbd>+<kbd>⇧</kbd>+<kbd>Z</kbd> |
| Switch preset in the editor | <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> | <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> |
| Go to the next scene on Stage | <kbd>Page Up</kbd> / <kbd>Page Down</kbd> | <kbd>Page Up</kbd> / <kbd>Page Down</kbd> |
| Call a scene with your foot | Program Change 1, 2, 3… from the MIDI foot controller | same |

## Common problems

<details>
<summary><b>The pedal won't connect</b></summary>

- Close CubeSuite: only one program at a time can use the pedal's MIDI.
- Change the cable: many USB cables only charge and don't carry data.
- On macOS and Linux, check that the app opened in Chrome, Edge, Brave or Chromium. If you declined the MIDI request,
  allow MIDI in the site's permissions, from the app window's menu.
- If it gets stuck on "Connecting…", unplug the cable, plug it back in and click **Connect** once more.

</details>

<details>
<summary><b>I changed the sound and it disappeared when I turned the pedal off</b></summary>

Moving the knobs only plays live. To keep it on the pedal, click **Save to pedal**. Stage also only plays live:
the scenes stay in the app.

</details>

<details>
<summary><b>Can I switch presets (A, B, C) from the computer?</b></summary>

No: the pedal ignores that command over USB. Stage works around this by sending the whole tone live to the preset
the pedal is on.

</details>

<details>
<summary><b>How do I switch scenes with a MIDI foot controller?</b></summary>

Connect the controller to the computer (USB or Bluetooth) and, on **Stage**, click **MIDI pedal** and pick its name.
Step on a switch: the app shows what it received. With no setup, Program 1, 2, 3… call scenes 1, 2, 3.
For other functions, click **Learn** next to Next scene, Previous scene, CLICK or PAD and step on the switch.
To give a scene a different switch: **Edit scenes → MIDI pedal**. Switches that send CC must be in
momentary mode. The controller doesn't talk to the CUBE: it talks to the app, which sends the scene's tone to the pedal.

</details>

<details>
<summary><b>How do I send a tone to someone else?</b></summary>

In the **Library**, click the share button on the card (or, in the Editor, **Preset → Share**). The app copies
a message with a code that starts with `aurora-rig:`. Paste it into a chat. Whoever receives it clicks **Paste code** in the
Library and pastes the whole message. The code carries the 10 knobs and the 3 blocks; replaced cabinets (IR) don't go with it.

</details>

<details>
<summary><b>How do I get the pad to play together with the guitar?</b></summary>

On the **Practice** tab, in the pad, choose **Output → Pedal (USB-Audio)**. The pad then plays through the headphones and the pedal's output,
together with the guitar, and the pedal's delay and reverb also affect the pad. Keep the pad's **Space** low so you don't
stack two reverbs, and use **Shimmer**, which the pedal doesn't have. If the pedal doesn't show up in the list, turn on the tuner once:
the system only shows the output names after you allow audio access.

</details>

<details>
<summary><b>Does Aurora RIG improve the pedal's hardware?</b></summary>

No. The input preamp, the converters (AD/DA) and the dynamic range are parts of the board and the factory firmware,
and no program over USB changes that. The noise and the headroom stay the same.

The app only touches what the pedal lets you change: the knob values, presets A, B and C and the 8 cabinets (IR).
That's where you can really gain sound: better-adjusted tones and, above all, better cabinets, which weigh a lot
in the result. In other words, it gets more out of the pedal you already have; it doesn't turn it into another one.

</details>

<details>
<summary><b>Where are my tones stored?</b></summary>

On your computer: `%LOCALAPPDATA%\AuroraRIG` (Windows), `~/Library/Application Support/AuroraRIG` (macOS) or
`~/.config/AuroraRIG` (Linux). To move them to another computer, use the **App data** section on the **Backup** tab.

</details>

## What has been tested

| | Status |
|---|---|
| Reading and saving presets, live editing | Tested on a real pedal (Guitar version) |
| Bass (CUBE Baby Bass) | Tested on a real pedal: chip recognition, reading the presets and the 8 cabinets. The sound of each knob hasn't been checked by ear yet |
| Acoustic knob ranges | They come from the official CubeSuite and from another editor; not yet tested on a pedal of this version |
| Saving cabinets (IR) | Tested in Simulate mode and with a fake pedal in the automated tests. Back up first |
| Saving IR on Bass and Acoustic | Enabled with a warning: on Bass the cabinets have already been read on a real pedal, but saving hasn't been tested yet |
| Tablet | Layout checked in the browser at 768×1024, 1024×768 and 1180×820; not yet tested on a real tablet |
| Pad playing through the pedal (USB) | Tested on a real pedal (Guitar version): the pedal's delay and reverb affect the pad |
| A/B recorder and cabinet microphone | Tested in the browser with simulated audio input; not yet tested with the pedal connected |
| MIDI foot controller | Tested with a simulated controller in the browser; not yet tested with a real controller |
| Input meter | Tested with a signal generated in the browser; not yet tested with the guitar on the pedal |
| Linux | Tested with Google Chrome |
| macOS | Builds and packages; not yet tested on a Mac |
| Setlist, looper and "I want this sound" | Tested in the browser (Simulate mode, generated audio); not yet tested with the pedal connected |
| Delay in time | The calibration was tested in Simulate mode; it still needs calibrating on a real pedal |
| Capture the cabinet | The math is tested in the automated tests (sweep recorded and recovered); not yet tested with a microphone and an amp |
| NAM capture | **In testing:** file reading was compared with the official NAM library, and listening and saving were tested in Simulate mode; the sound hasn't been tested with the pedal connected yet |
| Pitch | **In testing:** checked in the browser with a computer-generated guitar; latency and sound not yet tested with the pedal connected |
| Android | Phone layout checked in the browser at 360 and 390 px; not yet tested on a phone |

Tested on something that isn't listed here? Tell us in an [issue](https://github.com/lucasrmonteiro07/aurora-rig/issues).

## How it works

```mermaid
flowchart LR
  A[Aurora RIG] -->|serves the embedded interface| B[Window: WebView2 on Windows,<br>Chrome/Edge on macOS and Linux]
  B -->|Web MIDI + SysEx| C((CUBE Baby))
  C -->|USB audio: tuner and recorder| B
  B -->|USB audio: pad| C
  B -->|localStorage| D[(Tones, pedalboard, backups)]
```

A small Go executable serves the interface at `127.0.0.1:47821` and opens it in a window. The interface talks to the
pedal through Web MIDI with SysEx. Nothing leaves the computer.

- **`main.go`**: the local server. It only answers the app's own address (protects against DNS rebinding) and sends a
  content policy that only lets the app's scripts run.
- **`main_windows.go`**: the WebView2 window, with no title bar.
- **`main_unix.go`** (macOS and Linux): finds Chrome, Edge, Brave, Chromium or Vivaldi, opens the app in its own window
  with a separate profile and quits when it closes.
- **`web/`**: the whole interface in plain HTML, CSS and JavaScript, with no build step.

<details>
<summary><b>Protocol and knob map</b></summary>

The messages are SysEx: `F0 <7 bits( 00 59 type length content checksum )> F7`. The preset bank is 48 bytes
(16 per preset) in memory 5, and each knob also has a live address. The knob's position on the panel defines the byte:

| position | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| byte | 5 | 9 | 3 | 7 | 4 | 6 | 8 | 2 | 1 | 0 |
| Guitar | VOLUME | IR CAB | REVERB | MIX | FB | TIME | MOD | TONE | GAIN | TYPE |
| Bass | VOLUME | IR CAB | TIME | SPACE | MOD | COMP | BASS | MID | TREB | BOOST |
| Acoustic | VOLUME | IR CAB | TIME | SPACE | MOD | ANTI FB | COMP | BASS | MID | TREB |

Bytes 10, 11 and 12 are the footswitches. On Acoustic, the cabinets' address was confirmed by another community
project, not by us.

</details>

<details>
<summary><b>Cabinet (IR) format</b></summary>

Each cabinet is a 4096-byte sector in flash (memory 0, starting at `0x69000`): 4 bytes of presence, the microphone
distance as a float32 (the app limits it to 5–95%, because at either end the sound disappears) and 512 float32 samples at 48 kHz.

When importing a `.wav`, the app resamples to 48 kHz (windowed sinc), trims the silence at the start, picks the channel,
can convert to minimum phase (fits the body of a long IR inside the 10.7 ms), smooths the cut and normalizes the peak.
32-bit, stereo and 44.1 kHz WAVs are read correctly.

**Listen on the pedal** plays the IR from RAM, without saving. **Save** checks the chip and the cabinets' address as reported by
the pedal itself, reads what is there (and warns if it changed outside the app), erases the sector, writes only the necessary bytes,
reads everything back and checks it byte by byte. **Factory (CubeSuite)…** rewrites the originals from the files in the
CubeSuite `bin` folder.

The 22 cabinets in the library are generated in the app from each one's typical response curve. They are approximations, not
recordings of the original cabinets.

</details>

## Development

Requirements: **Go 1.27+** and **Node 20+** (only for the tests).

```sh
npm test                    # protocol, IR, MIDI (with a fake pedal), tuner, recorder, pad and tone codes
go test ./...               # local server
go run tools/empacotar.go   # builds the Windows, macOS and Linux packages in dist/
```

Go compiles for macOS and Linux from any system (no CGO). The package version comes from
`winres/winres.json` (and `web/version.js` must be the same; the test checks it). Windows executable only: `go build -ldflags "-H windowsgui -s -w" -o AuroraRIG.exe .`

To work on the interface only, serve the `web/` folder and open it in Chrome or Edge:

```sh
python -m http.server 47822 --directory web
```

When you change the icon, regenerate `rsrc_windows_amd64.syso` with
[`go-winres`](https://github.com/tc-hib/go-winres): `go-winres make --arch amd64,386`.

```
aurora-rig/
├── main.go               # local server (all systems)
├── main_windows.go       # Windows WebView2 window
├── main_unix.go          # macOS and Linux: Chrome/Edge/Brave app window
├── tools/empacotar.go    # packages for the three systems in dist/
├── winres/               # icons and version (the Windows .syso comes from here)
├── web/                  # the interface, embedded in the executable
│   ├── index.html · app.css · app.js
│   ├── protocol.js       # SysEx, bank and versions (Guitar, Bass, Acoustic)
│   ├── midi.js           # connection to the pedal and the simulator
│   ├── ir.js             # cabinet format and WAV reading
│   ├── cablib.js         # cabinet library (curves and drawings)
│   ├── presets.js        # ready-made tones, tone guides and classics
│   ├── tuner.js          # tuner
│   ├── metronome.js      # metronome (+ metro-timer.js, the clock in a worker)
│   ├── recorder.js       # A/B take recorder and WAV
│   ├── pad.js            # synthesized ambience pad
│   ├── share.js          # tone code for sharing
│   ├── footctl.js        # MIDI foot controller (Stage)
│   └── version.js        # app version
├── tests/                # Node tests, no dependencies
└── docs/img/             # images for this README
```

**Languages.** The app is written in Portuguese; `web/i18n.js` swaps each text on screen for its translation from `web/i18n/en.js`, `es.js` and `it.js`. After changing texts, run `node tools/i18n-extrair.mjs`, translate the new ones in `tools/i18n/trad-*.json` and run `node tools/i18n-juntar.mjs` (`npm test` warns you if any are missing).

## Notice

Independent project, not affiliated with M-VAVE or CUVAVE. **CUBE Baby**, **M-VAVE** and **CUVAVE** are trademarks of
their owners. The pedals on the Classics tab have their own names and looks; the famous pedal appears only as a sound reference
("... style"). Writing to the pedal's memory is at your own risk: back up first.

## License

[MIT](LICENSE): you can use, copy, modify and distribute it, including in commercial projects, as long as you keep the
copyright notice.
