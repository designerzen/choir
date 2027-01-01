# Choir — Procedural Physical-Model Choir Synthesizer

A zero-sample, physically modelled choir synthesizer for Web Audio (`AudioWorklet` + SIMD WebAssembly) simulating up to **48 individual singers** in real time.

Each singer has modelled lungs, trachea, vocal folds (chest and head voice), vocal tract, nasal passages, individual vibrato/timing/pitch scatter, and stereo stage placement inside an 8-line Householder hall.

## Live Demo & DSP Test Pages

Deployed automatically via GitHub Pages on pushes to `main`:

- **Choir Studio (`index.html`)** — Playable keyboard, Web MIDI support, choral cadences, SATB ensembles, styles (Chamber, Cathedral, Opera, Whispered, Humming, Soloists), continuous vowel morphing, and live visualizer.
- **Voice Lab & DSP Test (`test.html`)** — Audition each SATB section, inspect formants in real time, and run the in-browser AudioWorklet + WASM self-test suite.

## Usage

```ts
import { ChoirEngine, CHOIR_STYLES } from "choir"

const context = new AudioContext()
const choir = new ChoirEngine(context, context.destination)
await choir.initialize()

choir.configure({
	ensemble: "Mixed",
	vowel: 50, // Ah (0 = Oo .. 100 = Ee)
	...CHOIR_STYLES.Cathedral
})

await choir.singCadence()
```

## Development

```bash
pnpm install
pnpm type-check
pnpm test
pnpm dev
pnpm build
```

To rebuild `src/air.wasm` after editing `src/air.assembly.ts`:

```bash
pnpm build:wasm
```

## License & Attribution

- Code: **AGPL-3.0-or-later** ([LICENSE](./LICENSE)).
- Hybrid is the default for new voices. A 16-unit neural network predicts five smoothed spectral gains from section, vowel, pitch and vocal effort. The physical model generates the sound. Organic bypasses this filter. Existing mode selections still apply.
- Organic and Hybrid draw on eight sustained vowel passages per singer from VocalSet. Pitch, level and spectral tilt move together across each passage. The engine crossfades between passages, carries the motion through legato changes and shapes attacks and releases from measured contours. The package contains control data only for these performances.
- Tract anatomy tables in `src/voices.ts` are fitted to **VocalSet** (Wilkins et al., ISMIR 2018, CC BY 4.0). See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
