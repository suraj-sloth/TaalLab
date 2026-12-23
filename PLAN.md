# TaalLab — Project Plan

> **Taal** (ताल) is the rhythmic cycle in Indian classical music. **TaalLab** is a lab for learning rhythm and making music.
>
> Status: **M1 (Groove Anatomy), the Rust/WASM pipeline, M2 (WAV export), Live coding, M3 (Synth Anatomy), Song mode, M4 (Acid Box), Harmony (keys, chords, lead) and the Sampler (record/import, chops) with pan/reverb/delay sends are built. Next: the rest of M5 (EQ, meters, save/load, stems).** Lessons for everything built so far: `LESSONS.md`. Last updated 2026-12-23.

## 1. Intent

Two goals, pursued together:

1. **Learn DJing and music production from zero.** The genres are house, UK garage (UKG), acid, techno, minimal and industrial.
2. **Build TaalLab.** It is a set of small web apps where each app teaches one music concept. Over time the apps grow into a **full groovebox production app**, hosted on a personal Linux homelab.

Building and learning feed each other. Coding a swing slider teaches what swing is, and DJing teaches the phrase structure the arrangement tools need.

### What each lab app is
Every app is one lesson with three parts:
- **Explain:** a short text on the concept.
- **Play:** knobs, a step grid or decks to experiment with.
- **Challenge:** a scored task (match the sound, rebuild the beat, beatmatch by ear).

### What the final product is
A **groovebox**, not a DAW clone. It has:
- patterns and a step sequencer, plus song mode (chaining patterns into a track)
- drum voices, synths and a sampler
- effects and a mixer
- save/load, and export (WAV, stems, MIDI)

It focuses on techno-family music. Full-length polished tracks can still be finished in Ableton Live later.

---

## 2. App catalog

| # | App | Stage | Teaches | Becomes (groovebox module) |
|---|-----|-------|---------|-----------------------------|
| 1 | **Groove Anatomy** | Ear & rhythm | What kick/hat/clap/bass each do, toggled layer by layer, with house/UKG/techno presets | Drum sequencer + step grid |
| 2 | **Swing Lab** | Ear & rhythm | Swing/shuffle: a slider turns a straight beat into UKG 2-step | Groove/swing engine |
| 3 | **Phrase Counter** | Ear & rhythm | Beats → bars → 8/16/32-bar phrases on real tracks | Song-mode timeline |
| 4 | **BPM & Genre Quiz** | Ear & rhythm | Tempo feel per genre, tap tempo | Tap-tempo control |
| 5 | **Beatmatch Trainer** | DJing | Matching tempo by ear, no sync, scored | Tempo/nudge controls |
| 6 | **EQ Blend Simulator** | DJing | 3-band EQ and bass swaps, with a bass-clash meter | Mixer EQ |
| 7 | **Phrase Mix Trainer** | DJing | When to bring the next track in | Arrangement markers |
| 8 | **Copy the Beat** | Production | Hear a loop, rebuild it on the grid, get scored (ear training) | Pattern editor |
| 9 | **Synth Anatomy** | Production | Oscillator → filter → envelope, unlocked step by step, "match this sound" | Synth voice |
| 10 | **Acid Box** | Production | 303-style cutoff, resonance, accent, slide | Acid bass voice (Rust filter) |
| 11 | **Scale & Chord Helper** | Production | C minor scale, minor chords, with an on-screen piano | Note input / scale lock |
| 12 | **Arrangement Builder** | Production | Intro / build / drop / break / outro blocks | Song mode |
| 13 | **EQ Ear Trainer** | Production | "Which band was boosted?" | Mixer skills |

### Build order
1. **Groove Anatomy.** It produces the shared audio engine, scheduler and step grid that most other apps reuse.
2. Swing Lab
3. Beatmatch Trainer
4. Phrase Counter
5. Synth Anatomy
6. **Acid Box**, the first serious Rust DSP module.

The rest follow as the learning stages reach them.

---

## 3. Tech stack (decided 2026-12-22, "middle path")

| Layer | Choice |
|-------|--------|
| UI language | **TypeScript** |
| UI framework | **Svelte**: simple, close to HTML, compiles to plain JS, handles many live knobs/meters well |
| Build tool | **Vite**: instant reloads in development, outputs static files |
| Sound, ~80% | **Browser built-in Web Audio parts**: oscillators, sample playback, convolution reverb, delay, gain, panning, mixing |
| Sound, custom/character | **Rust → WebAssembly running in AudioWorklets**: 303-style ladder/diode filter, industrial distortion, later custom synth voices |
| Hosting | **Proxmox VM on the homelab**, served by Tailscale Serve over HTTPS (Caddy if custom headers are needed) |

All design decisions, with reasons and alternatives, are logged in [DECISIONS.md](DECISIONS.md).

### Rules
- **No custom sound code in JS/TS.** Custom DSP goes in Rust, so the audio thread never pauses for JavaScript garbage collection. Pauses like that are what cause clicks.
- **Start Rust on day 1, but small.** Write one small Rust module (e.g. your own oscillator) early, while the built-in parts carry the rest.

### Why this choice, and why not the alternatives
- **Why built-ins + Rust:**
  - The built-in parts are already fast native code and glitch-free, and they give working sound in days.
  - Rust adds what they cannot do, such as the internals of a filter (slope, saturation in the feedback loop). That internal character is what defines acid and industrial sounds.
- **Full Rust UI (Leptos/Dioxus):**
  - Almost no ready-made audio widgets, so knobs, faders and grids would all be hand-built.
  - Young APIs that keep changing.
  - Rebuilds take 5–30 s per change, and browser access through web-sys is verbose.
  - Same audio latency as a TS UI, so nothing is gained.
- **Full Rust sound from day 1:**
  - No extra stability, because built-ins are also GC-free.
  - ~4–6 weeks before the first beat, since every oscillator, envelope and mixer would be hand-written first.
- **TypeScript only:**
  - The fastest start, but no authentic 303 squelch or analog-style distortion.
  - Writing custom DSP in JS risks GC clicks.
- **Go:**
  - GC pauses, large WASM binaries, and it can't run in an AudioWorklet.
  - Good later for a **backend** only.
- **Python:**
  - In the browser it needs Pyodide (10 MB+) and is too slow for real-time audio.
  - Good for **offline tools** only, e.g. librosa to analyze BPM, key and phrases across a DJ library.
- **Other compile-to-JS languages (Elm, ReScript, Dart/Flutter, Kotlin/JS):** small audio ecosystems, or a poor fit with Web Audio. TypeScript has nearly every Web Audio/MIDI example and library.

---

## 4. Audio architecture notes

- **Sound is numbers.** The app handles 44,100 samples per second, each between -1 and 1:
  - synths are formulas that generate them;
  - effects are math applied to them;
  - mixing is adding streams together;
  - export is writing them to a file.
- **Threads:** the UI (Svelte/TS) runs on the main thread, and audio runs on a separate high-priority audio thread. The UI language does not affect audio latency.
- **Sequencer:** a look-ahead scheduler queues notes about 100 ms ahead on the sample-accurate audio clock, so a busy UI never makes the beat drift.
- **Latency:**
  - Browser output on a Mac is about 10–25 ms. The audio thread renders 128-sample blocks, about 3 ms at 44.1 kHz.
  - That is fine for sequencing and casual live playing.
  - **Upgrade path** if pro latency (~3–6 ms) is ever needed: run the same Rust DSP natively in a Tauri desktop app with cpal on CoreAudio.
- **Where audio can still break, with any stack:** CPU overload (too many voices or effects), and Bluetooth headphones (100–200 ms of added latency; use wired ones).

### Input
- The Casio keyboard has **no MIDI**, so it cannot control software.
- Note input in the app comes from:
  - the **QWERTY keyboard** mapped to notes;
  - an **on-screen piano**;
  - **Web MIDI**, for the DDJ-FLX4 (a class-compliant MIDI device) or a future MIDI keyboard.

### Export
- **WAV:** OfflineAudioContext renders the whole song faster than real time, built-in parts and Rust worklets included. The result is encoded as 16/24/32-bit PCM WAV and downloaded. Everything happens in the browser; the server is not involved.
- **Live take:** record real-time output, with knob movements, while performing.
- **Later:** stems (one WAV per track) and MIDI export for Ableton.

---

## 5. Hosting (Linux homelab)

- Vite builds the app into **static files**, which the VM only has to serve.
- The server only delivers files. All audio runs in the visitor's browser, so server specs don't affect sound or latency.
- **HTTPS is required, even on the LAN.** AudioWorklet, Web MIDI and microphone access only work in a secure context, so a plain `http://192.168.x.x` will fail. Options:
  - **Tailscale certificates:** HTTPS that also works from anywhere.
  - **Caddy's internal CA:** HTTPS for the LAN only.
- If WebAssembly threads or SharedArrayBuffer are used later, send the `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` headers.
- **Optional backend later** (saved projects, sample library, sharing tracks): Rust (Axum) or Go.
- **Live since 2026-12-24** at `https://music.<tailnet>.ts.net/` (tailnet only). Deploy with `./deploy/deploy.sh`.
- **Decided 2026-12-24:** a dedicated Proxmox VM for music (Debian 13, hostname `music`, shared by music projects; see D20). **Tailscale Serve** serves the files with a `*.ts.net` HTTPS certificate: no Docker, no Caddy. Caddy is the ready-made upgrade if custom headers are needed. The app is built on the Mac and copied over with rsync. Setup checklist: [deploy/README.md](deploy/README.md). The reasoning (homelab vs Vercel, VM vs LXC, Tailscale Serve vs Caddy) is in [DECISIONS.md](DECISIONS.md) D13–D18.

---

## 6. Milestones and rough timeline

Assumes about **4–5 h/week** on the app, with Claude assisting. The rest of the week goes to DJing and production practice.

| Milestone | Contents | Rough time |
|-----------|----------|------------|
| **M1: First beat** ✅ built 2026-12-22 (`app/`) | Groove Anatomy: 16-step drum machine (kick, clap, closed/open hat, bass), play/stop, BPM, swing, mute/solo/volume, 4 genre presets, lesson panel | 1–2 weeks |
| **Rust setup** ✅ built 2026-12-22 (`engine/`) | Rust → WASM → AudioWorklet pipeline working; first Rust module: **Drive** (tanh soft-clip saturation on the master bus) | +1–2 weeks |
| **M2: WAV export** ✅ built 2026-12-22 | OfflineAudioContext render (Rust Drive included) + WAV encoder (16/24/32-bit) + download; exports are seamless loops (a warm-up bar is rendered and discarded) | +2–3 days |
| **Live coding** ✅ built 2026-12-22 (`app/src/live/`) | A pattern language (a TidalCycles-style subset): `~` rests, `[ ]` groups, `*n` repeat, `< >` one choice per bar, `?` seeded random drops, `(k,n,r)` Euclidean rhythms, `,` layers. One line per track; Ctrl+Enter applies the change on the next bar; errors leave the old groove playing. The grid and the code stay in sync both ways. New **tabla** track with bols (dha, dhin, tin, ta, ti, ra, ki, ge…) and Teental / Tabla Techno presets. Unit tests with Vitest | +2–3 days |
| **M3: Bass synth** ✅ built 2026-12-22 | Synth Anatomy: subtractive bass synth (saw/square/triangle/sine + sub → low-pass filter with resonance and its own envelope → ADSR amp, gate), 7 sound presets, a live waveform scope plus spectrum with the filter curve, an ADSR picture, a playable keyboard (computer keys and on-screen), and an ear challenge ("which knob changed?"). Built from Web Audio nodes, no custom DSP | +1–2 weeks |
| **Song mode** ✅ built 2026-12-22 | `scene` blocks + `song "intro*8 drop*16 …"` in live code; shared lines play in every scene; timeline with phrase marks, click to start or jump on the next bar, loop section or song, play/pause/stop; whole-song WAV export (from silence, with a 2 s tail). Pulled forward from M5. Also: a master limiter, and offline rendering booked in 1/8-bar windows so long songs render fast | +3–4 days |
| **M4: Acid Box** ✅ built 2026-12-22 | A TB-303-style voice written in Rust (`engine/src/acid.rs`): band-limited saw/square, a 4-pole zero-delay-feedback ladder filter with tanh-saturated resonance, a filter envelope, accent (with the build-up "sweep" of accents in a row), slide (gate held = glide), and distortion. It runs in one AudioWorklet and is played sample-accurately through AudioParams (pitch/gate/accent), live and offline. New `acid` track with `^` accent / `-` slide marks; grid Ctrl/⌘-click cycles marks; the keyboard can play it (legato = slide, Shift = accent); 4 sounds, a scope, and an ear challenge (spot the accent/slide). Presets: Acid house, Acid techno | +2–3 weeks |
| **Harmony + Sampler** ✅ built 2026-12-23 | Music between the beats. `key "a minor"` line; `chords` track (names like `am7 fmaj7` or Roman numerals `i iv vi7` in the key, voiced around A3, one detuned synth voice per note; pad/stab/keys/dub sounds); `lead` track (lead sounds; grid Shift-click walks the scale). `vox` track plays slices `s1 s2…` of a sample: record from the mic (call processing off, silence trimmed) or import a file, chop into equal slices or at transients, pitch/reverse/gain/choke, kept in IndexedDB. Mixer: per-track pan (equal power, unity at centre) and sends to one shared convolution reverb (generated IR, lows filtered) and one tempo-synced ping-pong delay; loops warm up long enough that effect tails loop seamlessly. Harmony, Sampler and Mixer panels; presets Deep house chords, Garage stabs, Vocal chops. Pulled forward from M5 | +1 week |
| **M5: Groovebox** | Rest: EQ, level meters, save/load projects, stems (song mode, mixer sends, effects, sampler already built) | ~4–6 months total |

These are estimates. Learning stages and real life will shift them.

---

## 7. Open items / later decisions
- Sample sources for drum kits (self-synthesized vs free packs; licensing for hosted samples).
- Project file format for save/load (JSON in browser storage first, then a backend).
- Whether a backend is wanted, and Rust (Axum) vs Go for it.
- Whether a native desktop build (Tauri + cpal) is ever needed.
- Whether to run `git init` for this folder (`LEARNING.md` is already in `.gitignore`).
