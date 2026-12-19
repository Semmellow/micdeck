# MicDeck

**OBS Studio's microphone filters, for every app.** MicDeck runs your microphone through the same filters you use in OBS (RNNoise noise suppression, noise gate, compressor, limiter, expander, 3-band EQ…) in real time. The cleaned-up audio then goes to Discord, Zoom, Teams, recording apps, and any other app that uses a microphone. It runs on macOS, Windows and Linux.

[Türkçe](README.tr.md) · [**Download**](https://github.com/Semmellow/micdeck/releases/latest)

![MicDeck in Simple mode](docs/simple-en.png)

```
Microphone ──► MicDeck (filter chain) ──► Virtual cable ──► Discord / Zoom / recording / …
                                    └──► (optional) your headphones: "Monitor"
```

## Features

- **Simple mode for everyone:** four plain settings (noise removal with optional room-echo reduction, volume, silence when not talking, voice tone), a fun voice effect (Deep, High, Robot, Radio) and one *Auto-set* button. MicDeck builds the filter chain for you. Switch to **Advanced** any time for the full filter chain, with live levels, a noise-gate view and a *hold to hear without filters* button:

  ![Advanced mode](docs/screenshot-en.png)
- **Setup wizard:** on first launch MicDeck walks you through picking your mic, installing the virtual cable, tuning to your voice and setting up Discord. A status line always tells you where your voice is going.

- **The same filters as OBS:** Noise Suppression (RNNoise), Noise Gate, Compressor, Limiter, Expander, Upward Compressor, 3-Band Equalizer, Gain and Invert Polarity. The algorithms are ported from OBS's own source code, with the same settings, ranges and defaults.
- **Extra filters OBS doesn't have:** a High-Pass Filter (cuts rumble and desk thumps), a De-esser (tames harsh "s" sounds), a 4-band Parametric Equalizer, a **De-reverb** that reduces room echo, and a **Voice Changer** (deeper/higher pitch, robot and radio effects). RNNoise also gets an *Intensity* setting, so you can keep some of the room sound.
- **Live spectrum:** see your voice before and after the filters, and the exact curve of the EQ or high-pass filter you're editing.
- **Import from OBS in one click:** MicDeck finds your OBS scene collections and copies your mic's filters with their exact settings.
- **Export to OBS:** save your MicDeck settings as a new OBS scene collection with a mic source and its filters. Filters OBS doesn't have are skipped, and MicDeck tells you which ones.
- **Light, Dark or System theme**, with a native-looking window on macOS, Windows and Linux.
- **Runs in the background:** closing the window keeps MicDeck running in the menu bar (macOS) or system tray (Windows, Linux).
- **Starts with your computer** (you can turn this off) and opens hidden in the background.
- **Low CPU and low latency:** filters run on the real-time audio thread and add about 10–20 ms.
- **Auto setup:** stay quiet for 3 seconds, then speak for 5. MicDeck measures your mic and sets the gain, noise gate and compressor for you.
- **Before/after sound test:** record 5 seconds and listen to yourself without and with filters.
- **Presets:** built-in chains for Discord, streaming and podcasts. Save your own presets, and export them to share with others.
- **Global hotkeys and mute:** mute your mic for every app at once, or turn the filters off and on, even while MicDeck runs in the background. The defaults are Ctrl/⌘+Alt+M and Ctrl/⌘+Alt+B, and you can change them.
- **Update notifications:** MicDeck tells you when a new version is out.
- **Languages:** English and Turkish.

## Install

### 1. Install a free virtual audio cable (one time)

MicDeck sends the processed audio to a virtual audio device, and your apps use that device as their microphone.

| | Install | MicDeck output | Microphone in Discord etc. |
|---|---|---|---|
| **macOS** | [BlackHole 2ch](https://existential.audio/blackhole/) (or `brew install blackhole-2ch`) | `BlackHole 2ch` | `BlackHole 2ch` |
| **Windows** | [VB-Audio Virtual Cable](https://vb-audio.com/Cable/) (restart your PC afterwards) | `CABLE Input` | `CABLE Output` |
| **Linux** | Nothing: MicDeck creates it itself (PipeWire or PulseAudio; needs `pactl`) | `MicDeck Output` | `MicDeck Microphone` |

MicDeck detects the cable and selects it as the output automatically.

### 2. Install MicDeck

Download the latest version from [**Releases**](https://github.com/Semmellow/micdeck/releases/latest).

**macOS:** Download `MicDeck-x.y.z-mac-arm64.dmg` (Apple Silicon: M1/M2/M3/M4) or `MicDeck-x.y.z-mac-x64.dmg` (Intel). Open it and drag **MicDeck** onto **Applications**.

The app is not notarized by Apple, so the first launch is blocked:

1. Open MicDeck once and close the warning.
2. Go to **System Settings → Privacy & Security** and click **Open Anyway** next to MicDeck.
3. Allow microphone access when asked.

**Windows:** Download `MicDeck-Setup-x.y.z.exe` and run it. It installs with one click and starts MicDeck. The installer is not code-signed, so Windows SmartScreen may show a warning: click **More info → Run anyway**.

**Linux:** Download `MicDeck-x.y.z-linux-x86_64.AppImage` (any distro: make it executable and run it) or `MicDeck-x.y.z-linux-amd64.deb` (Ubuntu/Debian: `sudo apt install ./MicDeck-*.deb`). If the AppImage doesn't start with a `libfuse.so.2` error, install FUSE 2 (`sudo apt install libfuse2t64`, or `libfuse2` on Ubuntu 22.04) or use the `.deb`.

### 3. Set up your apps

- **Discord:** Settings → Voice & Video → **Input Device**: `BlackHole 2ch` (macOS), `CABLE Output` (Windows) or `MicDeck Microphone` (Linux).
- **Turn off Discord's own filters:** Noise Suppression, Echo Cancellation and Automatic Gain Control. Otherwise your voice gets processed twice.
- **Other apps** (Zoom, OBS, QuickTime, Audacity…): choose the same device as the microphone.

## Usage

- **Simple or Advanced:** switch with the toggle at the top left. Your Simple settings carry over the first time you open Advanced; after that each mode keeps its own setup.
- **Add a filter:** **Add filter…** in the sidebar opens the same filter list as OBS. **−** removes the selected filter, **↑ ↓** reorder, and the switch next to the filter's name turns it on or off. Changes are heard instantly.
- **Import from OBS:** pick your mic source and press **Replace** (or **Append**). MicDeck looks in:
  - macOS: `~/Library/Application Support/obs-studio/basic/scenes/`
  - Windows: `%APPDATA%\obs-studio\basic\scenes\`

  You can also choose a scene collection `.json` file by hand.
- **Export to OBS:** click **Export to OBS** in the sidebar and save the file. In OBS, choose *Scene Collection → Import*, pick the file, then switch to the *MicDeck* collection. Your existing OBS scenes are not changed.
- **Filters switch** (top right): bypasses the whole chain, so you can compare before and after.
- **Monitor:** plays the processed audio to your headphones.
- **Quiet microphone?** Use **Auto setup**. You can also lower the Noise Gate's *Open/Close Threshold* or raise the input level in your system sound settings.

## OBS compatibility

| Filter | OBS source | Notes |
|---|---|---|
| Noise Suppression: RNNoise | `noise-suppress-filter.c` | xiph RNNoise 0.2, the same model OBS uses, bundled as WebAssembly |
| Noise Suppression: Speex-like | | A low-CPU spectral suppressor with the same "suppression level" setting. It is not Speex itself |
| Noise Gate | `noise-gate-filter.c` | Same algorithm |
| Compressor / Limiter | `compressor-filter.c`, `limiter-filter.c` | Same algorithm (no sidechain) |
| Expander / Upward Compressor | `expander-filter.c` | RMS/peak detection, knee, presets |
| 3-Band Equalizer | `eq-filter.c` | Same algorithm (800 Hz / 5 kHz crossover) |
| Gain, Invert Polarity | `gain-filter.c`, `invert-polarity.c` | |

**MicDeck-only filters:** High-Pass Filter, De-esser and Parametric Equalizer are standard RBJ biquad designs; De-reverb is spectral late-reverberation suppression (Lebart/Habets model); Voice Changer is a low-latency dual-tap pitch shifter. OBS doesn't have them, so they aren't part of OBS imports.

Not supported: VST 2.x plug-ins, the NVIDIA denoiser (imported as RNNoise) and sidechain.

## Build from source

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start            # run in development mode
npm test             # DSP and OBS import tests
npm run dist:mac     # on macOS  → dist/*.dmg
npm run dist:win     # on Windows → dist/*.exe
npm run dist:linux   # on Linux   → dist/*.AppImage, dist/*.deb
```

Pushing a `v*` tag builds all three platforms on GitHub Actions and publishes a release.

## License

GPL-2.0-or-later (see [LICENSE](LICENSE)). The filter algorithms follow OBS Studio (GPL-2.0). RNNoise © Xiph.Org Foundation (BSD-3-Clause), WebAssembly build © Jitsi (Apache-2.0). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

MicDeck is not affiliated with or endorsed by the OBS Project.
