# Third-party components

## RNNoise

`src/worklet/rnnoise-sync.js` contains xiph/rnnoise (v0.2) compiled to WebAssembly with Emscripten.
Source: https://github.com/jitsi/rnnoise-wasm (commit of 2025-02-03, `dist/rnnoise-sync.js`).

- RNNoise: Copyright (c) 2017-2018 Mozilla, 2007-2017 Jean-Marc Valin, 2005-2017 Xiph.Org Foundation. BSD 3-Clause License.
- rnnoise-wasm build scripts and package: Copyright Jitsi. Apache License 2.0 (`src/worklet/RNNOISE-WASM-LICENSE`).

## OBS Studio

The noise gate, compressor, limiter, expander and 3-band EQ algorithms in `src/worklet/dsp.js` follow the filters in OBS Studio's `plugins/obs-filters` (OBS Studio, GPL-2.0-or-later, https://github.com/obsproject/obs-studio). MicDeck is therefore distributed under GPL-2.0-or-later as well.

## Electron

The packaged app includes Electron (MIT License) and Chromium (BSD-style and other open-source licenses). Their license files ship inside the app bundle.
