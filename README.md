# TaalLab

> **Taal** (ताल) is the rhythmic cycle in Indian classical music. TaalLab is a lab for learning rhythm and making music.

A browser groovebox for learning techno production (house, UK garage, acid, techno, minimal, industrial) by building it. Each part of the app is a lesson: explain the concept, play with it, then take a challenge.

## What's in it

- **Rust → WebAssembly audio.** Custom sound runs in Rust on the browser's audio thread (AudioWorklets), with no JavaScript in the sound path:
  - a TB-303-style acid voice: band-limited oscillators, a zero-delay-feedback 4-pole ladder filter with saturated resonance, accent build-up, slide and distortion;
  - Drive: soft-clip saturation on the master output.
- **Live coding.** A TidalCycles/Strudel-style pattern language: rests, groups, alternation, Euclidean rhythms, seeded randomness, tabla bols. It stays in sync with a step grid in both directions.
- **Sequencer and song mode.** A 16-step grid, swing, scenes and a song timeline.
- **Sound.**
  - A subtractive bass synth.
  - Chords and leads in any key (chord names or Roman numerals).
  - A sampler: record from the mic or import a file, then chop it into slices.
- **Mixer.** Pan per track, plus reverb and tempo-synced ping-pong delay sends.
- **Export.** WAV (16/24/32-bit): seamless loops or whole songs, rendered offline faster than real time.
- **Lessons.** An in-app lesson panel and a written handbook, [LESSONS.md](LESSONS.md).

## Stack

TypeScript + Svelte 5 + Vite for the UI. The browser's built-in Web Audio parts handle most of the sound; Rust (no wasm-bindgen, plain `extern "C"` exports) handles custom DSP. Testing: Vitest, Rust unit tests, and Playwright browser checks.

Why it's built this way: [DECISIONS.md](DECISIONS.md). The plan and roadmap: [PLAN.md](PLAN.md).

## Run it

Requirements: Node.js, and Rust with `rustup target add wasm32-unknown-unknown`.

```sh
cd app
npm install
npm run dev        # builds the Rust DSP, then serves http://localhost:5173
npm test           # unit tests
npm run test:dsp   # Rust tests
npm run test:e2e   # browser checks (headless Chromium)
```

More detail: [app/README.md](app/README.md). Self-hosting (Proxmox VM + Tailscale HTTPS): [deploy/README.md](deploy/README.md).

## Layout

| Path | What it is |
|---|---|
| `engine/` | Rust DSP, compiled to WebAssembly |
| `app/` | The web app (Svelte + Web Audio) |
| `deploy/` | Self-hosting scripts and checklist |
| `LESSONS.md` | Music production handbook that goes with the app |
| `DECISIONS.md` | Design decisions, with reasons and trade-offs |

Built with [Claude Code](https://claude.com/claude-code).
