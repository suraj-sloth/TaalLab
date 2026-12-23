# TaalLab — Design decisions

Each entry records what was chosen, why, what was turned down, and what would make it worth revisiting. Newest entries are at the bottom of each section. The plan itself is in [PLAN.md](PLAN.md).

Format: **Decision** · *date* · why · alternatives · revisit when.

---

## Stack

### D1. The "middle path": TypeScript + Svelte UI, Web Audio built-ins, Rust/WASM for custom DSP
*2026-12-22*
- **Why:**
  - The built-in Web Audio parts are native code, glitch-free, and produced the first beat in days.
  - Rust adds what they can't do: the internals of a 303 filter, or distortion inside a feedback loop.
  - The UI runs on a different thread from the audio, so the UI language has no effect on latency.
- **Alternatives:**
  - All-Rust UI (Leptos/Dioxus): few audio widgets, young APIs, slow rebuilds.
  - All-Rust sound from day 1: 4–6 weeks before the first beat, for no extra stability.
  - TypeScript only: no authentic acid or industrial sound.
  - Go: its garbage collector pauses, and it can't run on the audio thread.
  - Python: too slow for real-time audio in the browser.
- **Revisit when:** pro-level latency (~3–6 ms) is needed. The plan then is a Tauri desktop app running the same Rust DSP natively.

### D2. Svelte over React/Vue
*2026-12-22*
- **Why:** close to plain HTML and compiles to small plain JS. Many live knobs and meters update cheaply, with no virtual DOM to diff on every change.
- **Alternatives:** React has the biggest ecosystem but needs more boilerplate and re-renders. Vue would also have worked.

### D3. No custom sound code in JS/TS
*2026-12-22*
- **Why:** JavaScript's garbage collector can pause the audio thread, which you hear as clicks. Built-in nodes and Rust have no such pauses.
- **Rule:** anything that computes samples by hand goes in Rust (`engine/`).

### D4. Rust → WASM with plain `extern "C"` exports, no wasm-bindgen
*2026-12-22*
- **Why:** the AudioWorklet loads the `.wasm` file directly, with no generated JS glue. That glue assumes browser APIs the audio thread doesn't have. Plain exports keep the worklet small and in our control.
- **Cost:** some memory plumbing is done by hand: samples are copied into a buffer shared with the WASM module.

---

## Engine and features

### D5. Our own engine, with Strudel/Tidal-style mini-notation, instead of adopting Strudel
*2026-12-22*
- **Why:** the sequencer, grid, Rust voices, song mode and export are all built on one engine we control. Using the same pattern syntax as Strudel means what you learn carries over.
- **Alternatives:** embedding Strudel. It is AGPL-licensed and would mean working around its engine.
- **Revisit when:** sharing patterns with the Strudel community matters (an optional "copy as Strudel" button).

### D6. Live coding built before M3; song mode pulled forward from M5
*2026-12-22*. Both were your requests, and both turned out to be foundations: song mode is built on live-code `scene` blocks.

### D7. The whole acid voice in Rust, in one AudioWorklet
*2026-12-22*
- **Why:** accent build-up, slide and the filter interact sample by sample. Built-in nodes can't reproduce that, and splitting the voice across several nodes would smear the timing.
- **How it's played:** sample-accurate AudioParams for pitch, gate and accent, both live and in offline export.

### D8. Offline export renders in 1/8-bar windows
*2026-12-22*
- **Why:** notes are scheduled just ahead of rendering instead of all at once. Long songs render fast, and the same scheduler is used live and offline.

### D9. Pan is unity at centre
*2026-12-23*
- **Why:** the browser's panner turns a mono sound at centre down by about 3 dB, so adding pan made every track quieter. Each track is kept mono and given a √2 boost after the panner, so centre sounds exactly as loud as before.

### D10. Reverb uses a generated impulse response, not recorded files
*2026-12-23*
- **Why:** no files to ship and no licences, and the size knob regenerates it. It's seeded, so every render is identical.
- **Revisit when:** a "real room" character is wanted. Then load recorded responses.

### D11. Mic recording with echo cancellation, noise suppression and auto gain off
*2026-12-23*
- **Why:** those are built for phone calls and make a voice or instrument sound robotic, with levels that pump. For music you want the raw signal; the sampler trims silence and sets the level itself.

### D12. Samples stored in the browser (IndexedDB) for now
*2026-12-23*
- **Why:** it needs no server and survives reloads.
- **Cost:** a sample exists only in the browser that recorded it.
- **Revisit when:** save/load arrives (M5), or you want the same samples on your phone and Mac. Then they move to the homelab (D14).

---

## Hosting

### D13. HTTPS everywhere, even at home
*2026-12-22*
- **Why:** browsers only allow AudioWorklet, Web MIDI and the microphone on secure pages, so `http://192.168.x.x` breaks the app. This is a requirement, not a choice.

### D14. Homelab (Proxmox), not Vercel
*2026-12-24*
- **Why:**
  - For a static app the two are equal, and hosting has no effect on sound or latency, because the audio runs in the browser.
  - The homelab wins once there's a server side, which Vercel can't do well or cheaply:
    - **stem separation** (Demucs): pull an a cappella out of a song;
    - BPM/key analysis (librosa) and ffmpeg conversion;
    - storage for projects and samples across devices, with no metered fees;
    - **phone as a wireless controller** over a WebSocket connection, which Vercel can't keep open;
    - privacy: recordings never leave home.
- **Where Vercel is better:** it stays up when the homelab doesn't, and needs no upkeep.
- **Revisit when:** you want a public link to share with friends. Vercel (or Tailscale Funnel) can sit alongside the homelab; the app is just static files.

### D15. A dedicated VM for music, separate from other projects
*2026-12-24*
- **Why:**
  - Music tools (stem separation later) can use a lot of CPU, so each VM can be sized, backed up or rebuilt on its own.
  - Problems in one project can't break the other.
- **VM rather than an LXC container:** Docker or a GPU later works cleanly in a VM. LXC needs workarounds (nesting, permissions) that can break on upgrades.
- **Size:** Debian 13, 2 cores, 2–4 GB RAM, 32 GB disk. Grow it when the backend arrives.

### D16. Tailscale for access and HTTPS
*2026-12-24*
- **Why:**
  - It gives a real trusted certificate for `taallab.<tailnet>.ts.net` with no domain and no open router ports.
  - It works from the Mac and the phone, at home or away.
  - Only your devices can reach it.
- **Alternatives:** a domain plus Let's Encrypt (needs a domain and public exposure); Caddy's internal CA (every device must trust a homemade certificate, and it works on the LAN only).

### D17. Tailscale Serve as the web server; Caddy only if needed
*2026-12-24*
- **Why:** Tailscale already provides the HTTPS certificate, and its built-in server (`tailscale serve`) can serve the app's folder and later send `/api` to a backend. That means no Docker and no Caddy: fewer parts on a new VM.
- **What it can't do (and why that's fine for now):**
  - Custom headers:
    - no cache rules: after a deploy you may need a hard reload (Cmd-Shift-R);
    - no microphone policy header;
    - no **COOP/COEP**, which WebAssembly threads require.
  - Compression: the app is small and the network is yours.
- **Revisit when** any of these happens. Then switch to Caddy; the config is ready in `deploy/caddy/`.
  - The Rust engine uses WebAssembly threads (needs COOP/COEP headers).
  - Stale versions after deploys get annoying.
  - A public domain is wanted without Tailscale.

### D18. Build on the Mac, copy to the VM with rsync
*2026-12-24*
- **Why:** the VM needs no Node, no Rust and no build tools: it only holds files. Deploying is one command (`./deploy/deploy.sh`), and the build is the same one the tests run against.
- **Revisit when:** there's a backend with its own build. Then it gets a container, or CI builds it.

### D20. The VM is named `music` and is shared by music projects; TaalLab gets the root URL
*2026-12-24*
- **Why:** you'll run other music projects on this VM too, so it's named after its purpose, not after one app. TaalLab is served at `https://music.<tailnet>.ts.net/`.
- **How more projects fit:**
  - each project gets its own folder, `/srv/<project>/` (TaalLab is in `/srv/taallab/site`);
  - each one is served on **its own HTTPS port** through Tailscale Serve (e.g. `tailscale serve --bg --https=8443 /srv/<project>/site`).
  - Separate ports mean no app has to be rebuilt to live under a sub-path like `/taallab/`.
- **Locked down at setup:** SSH accepts keys only (no passwords, no root login), password-free sudo for the admin user, automatic security updates, and the QEMU guest agent.
- **Revisit when:** you want one landing page that links all projects under one address. Then switch to Caddy with a path per project (D17).

---

## Working agreements

### D19. Personal notes stay out of git
*2026-12-22*. `LEARNING.md` and `.claude/settings.local.json` are gitignored, and so is `deploy/.env`, which holds your tailnet name. Public on GitHub since 2026-12-24 (`TaalLab`); personal notes and network details stay local.
