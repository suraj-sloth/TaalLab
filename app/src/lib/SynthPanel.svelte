<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import Knob from './Knob.svelte';
  import { SOUND_PRESETS, envelopeAt, filterPeak, resonanceToQ, type Wave } from '../audio/synth';
  import { CHALLENGE_KNOBS, makeChallenge, type Challenge, type ChallengeKnob } from './challenge';
  import { midiToName } from './presets';

  let { session }: { session: GrooveSession } = $props();

  // --- What each control does (shown when you hover or focus it) ---------------
  const INFO: Record<string, { title: string; text: string }> = {
    wave: {
      title: 'Oscillator: the raw tone',
      text: 'A wave repeating at the note\'s pitch. Its shape decides which harmonics (higher copies of the pitch) it has. Saw has all of them (bright, buzzy), square has odd ones (hollow), triangle has a few faint ones (soft), sine has none (pure). The filter can only remove harmonics, so bright waves give it the most to work with.',
    },
    sub: {
      title: 'Sub: weight underneath',
      text: 'A sine wave one octave below the note. It adds low-end weight without adding brightness. Felt more than heard, so use headphones; laptop speakers barely play it.',
    },
    cutoff: {
      title: 'Filter cutoff: how bright',
      text: 'A low-pass filter lets lows through and cuts highs. The cutoff is where the cutting starts. Turn it down and the sound gets darker and more muffled; up and it opens and gets brighter. Watch the spectrum: harmonics above the curve disappear. Sweeping the cutoff is the most-used move in dance music.',
    },
    resonance: {
      title: 'Resonance: the squelch',
      text: 'Boosts the frequencies right at the cutoff, making a peak (see the bump in the curve). Low = smooth. High = nasal, whistling, "yow". With a moving filter, this is the sound of acid house.',
    },
    envAmount: {
      title: 'Filter envelope amount',
      text: 'How far each note opens the filter above the cutoff (up to 5 octaves). The dashed curve shows where each note starts. Then the filter closes back down to the cutoff. More = a bright attack that darkens ("pew", "pluck"); 0 = the same tone all the way through.',
    },
    envDecay: {
      title: 'Filter envelope decay',
      text: 'How fast the filter closes from the dashed curve back to the cutoff. Short = a snappy pluck; long = a slow "wow" on every note.',
    },
    attack: {
      title: 'Attack',
      text: 'Amp envelope stage 1: how long each note takes to reach full volume. A few ms = punchy, with a hard edge. Hundreds of ms = it swells in like a pad.',
    },
    decay: {
      title: 'Decay',
      text: 'Stage 2: how long the volume takes to fall from full to the sustain level after the attack.',
    },
    sustain: {
      title: 'Sustain',
      text: 'Stage 3: the volume the note holds at while the key is down (a level, not a time). 100% = no drop after the attack; low = a short "blip" even when the note is long.',
    },
    release: {
      title: 'Release',
      text: 'Stage 4: how long the note takes to fade after the key is let go. Short = clean cut-off; long = notes hang and blur together.',
    },
    gate: {
      title: 'Gate: note length',
      text: 'How much of each sequencer step the note holds before it releases. Short = staccato, bouncy, with space between notes (the kick likes space). Long = legato, notes join up.',
    },
  };
  let infoKey = $state<string | null>(null);
  const sound = $derived(SOUND_PRESETS.find((s) => s.id === session.soundId));
  const edited = $derived(!!sound && JSON.stringify(sound.patch) !== JSON.stringify(session.patch));
  const info = $derived(infoKey ? INFO[infoKey] : sound ? { title: `Sound: ${sound.name}${edited ? ' (edited)' : ''}`, text: sound.description } : null);

  // --- Formatting ---------------------------------------------------------------
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${Math.round(v)} Hz`);
  const sec = (v: number) => (v >= 1 ? `${v.toFixed(2)} s` : `${Math.round(v * 1000)} ms`);

  const WAVES: { id: Wave; label: string; path: string }[] = [
    { id: 'sawtooth', label: 'Saw', path: 'M2 18 L14 4 L14 18 L26 4 L26 18 L38 4' },
    { id: 'square', label: 'Square', path: 'M2 18 L2 4 L11 4 L11 18 L20 18 L20 4 L29 4 L29 18 L38 18' },
    { id: 'triangle', label: 'Triangle', path: 'M2 18 L8 4 L14 18 L20 4 L26 18 L32 4 L38 18' },
    { id: 'sine', label: 'Sine', path: 'M2 11 C5 0, 9 0, 11 11 S17 22, 20 11 S26 0, 29 11 S35 22, 38 11' },
  ];

  // --- Envelope picture ---------------------------------------------------------
  const ENV_W = 280;
  const ENV_H = 70;
  const env = $derived.by(() => {
    const p = session.patch;
    const held = Math.max(p.attack + p.decay, 0.15) + 0.2;
    const total = held + p.release;
    const pts: string[] = [];
    for (let i = 0; i <= 160; i++) {
      const t = (i / 160) * total;
      pts.push(`${((t / total) * ENV_W).toFixed(1)},${(ENV_H - 4 - envelopeAt(t, held, p) * (ENV_H - 10)).toFixed(1)}`);
    }
    const x = (t: number) => (t / total) * ENV_W;
    return {
      points: pts.join(' '),
      marks: [
        { x: x(p.attack / 2), label: 'A' },
        { x: x(p.attack + Math.min(p.decay, held - p.attack) / 2), label: 'D' },
        { x: x((p.attack + p.decay + held) / 2), label: 'S' },
        { x: x(held + p.release / 2), label: 'R' },
      ],
      keyUp: x(held),
    };
  });

  // --- Filter curve + live spectrum, and the waveform scope ------------------------
  let spectrumCanvas = $state<HTMLCanvasElement>();
  let scopeCanvas = $state<HTMLCanvasElement>();
  const F_MIN = 20;
  const F_MAX = 16000;
  const N_FREQ = 200;
  const freqs = new Float32Array(Array.from({ length: N_FREQ }, (_, i) => F_MIN * (F_MAX / F_MIN) ** (i / (N_FREQ - 1))));
  let filterNode: BiquadFilterNode | null = null;

  /** The filter's response (dB) at the cutoff and at the envelope peak, drawn as curves. */
  function response(frequency: number, q: number): Float32Array {
    // getFrequencyResponse() works on any filter node; this one lives in a tiny offline context and never plays.
    filterNode ??= new BiquadFilterNode(new OfflineAudioContext(1, 128, 44100), { type: 'lowpass' });
    filterNode.frequency.value = frequency;
    filterNode.Q.value = q;
    const mag = new Float32Array(N_FREQ);
    filterNode.getFrequencyResponse(freqs, mag, new Float32Array(N_FREQ));
    return mag.map((m) => 20 * Math.log10(Math.max(m, 1e-6)));
  }
  const curves = $derived({
    cutoff: response(session.patch.cutoff, resonanceToQ(session.patch.resonance)),
    peak: response(filterPeak(session.patch), resonanceToQ(session.patch.resonance)),
  });

  $effect(() => {
    let raf = 0;
    let spec: Float32Array<ArrayBuffer> | null = null;
    let wave: Float32Array<ArrayBuffer> | null = null;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const an = session.analyser();
      if (an && (!spec || spec.length !== an.frequencyBinCount)) {
        spec = new Float32Array(an.frequencyBinCount);
        wave = new Float32Array(an.fftSize);
      }
      if (an && spec && wave) {
        an.getFloatFrequencyData(spec);
        an.getFloatTimeDomainData(wave);
      }
      drawSpectrum(an, spec);
      drawScope(wave);
    };
    frame();
    return () => cancelAnimationFrame(raf);
  });

  const xOfHz = (f: number, w: number) => (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * w;

  function drawSpectrum(an: AnalyserNode | null, spec: Float32Array | null) {
    const c = spectrumCanvas;
    if (!c) return;
    const g = c.getContext('2d')!;
    const { width: w, height: h } = c;
    g.clearRect(0, 0, w, h);
    // Octave grid lines with labels.
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.font = '10px system-ui';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
      const x = xOfHz(f, w);
      g.fillRect(x, 0, 1, h);
      g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x + 2, h - 3);
    }
    // What's sounding: the analyser's spectrum (dB), as a filled area.
    if (an && spec) {
      const binHz = an.context.sampleRate / an.fftSize;
      g.beginPath();
      g.moveTo(0, h);
      for (let x = 0; x < w; x++) {
        const f = F_MIN * (F_MAX / F_MIN) ** (x / w);
        const db = spec[Math.min(spec.length - 1, Math.round(f / binHz))];
        const y = h - ((Math.max(-100, db) + 100) / 85) * h;
        g.lineTo(x, y);
      }
      g.lineTo(w, h);
      g.fillStyle = 'rgba(179,136,255,0.45)';
      g.fill();
    }
    // The filter's shape: solid at the cutoff, dashed where each note starts (envelope peak).
    const yOfDb = (db: number) => h * 0.35 - (db / 30) * h * 0.35;
    const line = (mag: Float32Array, dash: number[], color: string) => {
      g.beginPath();
      mag.forEach((db, i) => {
        const x = xOfHz(freqs[i], w);
        const y = Math.min(h, Math.max(0, yOfDb(db)));
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      });
      g.setLineDash(dash);
      g.strokeStyle = color;
      g.lineWidth = 2;
      g.stroke();
      g.setLineDash([]);
    };
    if (session.patch.envAmount > 0) line(curves.peak, [5, 4], 'rgba(74,222,128,0.6)');
    line(curves.cutoff, [], '#4ade80');
  }

  function drawScope(wave: Float32Array | null) {
    const c = scopeCanvas;
    if (!c) return;
    const g = c.getContext('2d')!;
    const { width: w, height: h } = c;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.fillRect(0, h / 2, w, 1);
    if (!wave) return;
    // Start where the wave crosses zero going up, so the picture stands still.
    let start = 0;
    for (let i = 1; i < 1024; i++) {
      if (wave[i - 1] < 0 && wave[i] >= 0) {
        start = i;
        break;
      }
    }
    const n = 1600;
    let peak = 0.05;
    for (let i = start; i < start + n; i++) peak = Math.max(peak, Math.abs(wave[i]));
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const x = (i / n) * w;
      const y = h / 2 - (wave[start + i] / peak) * (h / 2 - 4);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.strokeStyle = '#b388ff';
    g.lineWidth = 2;
    g.stroke();
  }

  // --- Keyboard ------------------------------------------------------------------
  let octave = $state(1); // lowest C on the keyboard: C1 (MIDI 24)
  const baseMidi = $derived(12 * (octave + 1));
  const KEY_CODES = ['KeyA', 'KeyW', 'KeyS', 'KeyE', 'KeyD', 'KeyF', 'KeyT', 'KeyG', 'KeyY', 'KeyH', 'KeyU', 'KeyJ', 'KeyK', 'KeyO', 'KeyL', 'KeyP', 'Semicolon'];
  const KEY_LABELS = ['A', 'W', 'S', 'E', 'D', 'F', 'T', 'G', 'Y', 'H', 'U', 'J', 'K', 'O', 'L', 'P', ';'];
  const BLACK = new Set([1, 3, 6, 8, 10]);
  const keys = $derived.by(() => {
    const out: { midi: number; black: boolean; white: number; label: string }[] = [];
    let white = 0;
    for (let i = 0; i <= 24; i++) {
      const black = BLACK.has(i % 12);
      out.push({ midi: baseMidi + i, black, white: black ? white - 0.5 : white, label: KEY_LABELS[i] ?? '' });
      if (!black) white++;
    }
    return out;
  });
  const pressedByCode = new Map<string, number>();

  function typingTarget(t: EventTarget | null): boolean {
    if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
    return t instanceof HTMLInputElement && !['range', 'checkbox', 'button'].includes(t.type);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typingTarget(e.target)) return;
    if (e.code === 'KeyZ') octave = Math.max(0, octave - 1);
    else if (e.code === 'KeyX') octave = Math.min(4, octave + 1);
    else {
      const i = KEY_CODES.indexOf(e.code);
      if (i < 0) return;
      const midi = baseMidi + i;
      pressedByCode.set(e.code, midi);
      void session.noteOn(midi, e.shiftKey); // Shift = accent (acid)
    }
    e.preventDefault();
  }

  function onKeyUp(e: KeyboardEvent) {
    const midi = pressedByCode.get(e.code);
    if (midi === undefined) return;
    pressedByCode.delete(e.code);
    session.noteOff(midi);
  }

  function releaseAll() {
    pressedByCode.clear();
    session.allNotesOff();
  }

  // --- Ear challenge ------------------------------------------------------------
  let challenge = $state<Challenge | null>(null);
  let answer = $state<ChallengeKnob | null>(null);
  let score = $state({ right: 0, total: 0 });

  function newChallenge() {
    challenge = makeChallenge($state.snapshot(session.patch));
    answer = null;
    void session.playPhrase(challenge.a).then((len) => setTimeout(() => challenge && session.playPhrase(challenge.b), len * 1000 + 300));
  }

  function guess(k: ChallengeKnob) {
    if (!challenge || answer) return;
    answer = k;
    score = { right: score.right + (k === challenge.knob ? 1 : 0), total: score.total + 1 };
  }
</script>

<svelte:window onkeydown={onKeyDown} onkeyup={onKeyUp} onblur={releaseAll} />

<section class="synth">
  <header>
    <h3>Synth Anatomy <span>· bass</span></h3>
    <div class="sounds">
      {#each SOUND_PRESETS as s (s.id)}
        <button class={{ active: session.soundId === s.id }} onclick={() => session.loadSound(s)} onpointerenter={() => (infoKey = null)}
          >{s.name}</button
        >
      {/each}
    </div>
  </header>

  <div class="flow">
    <div class="stage">
      <h4>1 · Oscillator <small>makes the tone</small></h4>
      <div class="waves" role="radiogroup" aria-label="Wave">
        {#each WAVES as wv (wv.id)}
          <button
            role="radio"
            aria-checked={session.patch.wave === wv.id}
            class={['wave', { active: session.patch.wave === wv.id }]}
            onclick={() => (session.patch.wave = wv.id)}
            onpointerenter={() => (infoKey = 'wave')}
            onfocus={() => (infoKey = 'wave')}
          >
            <svg viewBox="0 0 40 22" width="40" height="22"><path d={wv.path} /></svg>
            {wv.label}
          </button>
        {/each}
      </div>
      <Knob label="Sub" bind:value={session.patch.sub} min={0} max={1} format={pct} onfocus={() => (infoKey = 'sub')} />
      <canvas bind:this={scopeCanvas} width="300" height="90" aria-label="Waveform of the bass"></canvas>
      <small class="caption">Waveform: the bass's actual shape (play a note)</small>
    </div>

    <div class="arrow" aria-hidden="true">→</div>

    <div class="stage">
      <h4>2 · Filter <small>removes brightness</small></h4>
      <div class="knobs">
        <Knob label="Cutoff" bind:value={session.patch.cutoff} min={40} max={8000} log format={hz} onfocus={() => (infoKey = 'cutoff')} />
        <Knob label="Resonance" bind:value={session.patch.resonance} min={0} max={1} format={pct} onfocus={() => (infoKey = 'resonance')} />
        <Knob label="Env amount" bind:value={session.patch.envAmount} min={0} max={1} format={pct} onfocus={() => (infoKey = 'envAmount')} />
        <Knob label="Env decay" bind:value={session.patch.envDecay} min={0.02} max={1.5} log format={sec} onfocus={() => (infoKey = 'envDecay')} />
      </div>
      <canvas bind:this={spectrumCanvas} width="420" height="110" aria-label="Filter curve and spectrum"></canvas>
      <small class="caption"
        ><span class="key green">━</span> filter at cutoff <span class="key green">┅</span> where notes start
        <span class="key purple">■</span> what's sounding</small
      >
    </div>

    <div class="arrow" aria-hidden="true">→</div>

    <div class="stage">
      <h4>3 · Amp envelope <small>volume over time</small></h4>
      <div class="knobs">
        <Knob label="Attack" bind:value={session.patch.attack} min={0.001} max={1} log format={sec} onfocus={() => (infoKey = 'attack')} />
        <Knob label="Decay" bind:value={session.patch.decay} min={0.02} max={2} log format={sec} onfocus={() => (infoKey = 'decay')} />
        <Knob label="Sustain" bind:value={session.patch.sustain} min={0} max={1} format={pct} onfocus={() => (infoKey = 'sustain')} />
        <Knob label="Release" bind:value={session.patch.release} min={0.01} max={2} log format={sec} onfocus={() => (infoKey = 'release')} />
        <Knob label="Gate" bind:value={session.patch.gate} min={0.1} max={1} format={pct} onfocus={() => (infoKey = 'gate')} />
      </div>
      <svg class="env" viewBox="0 0 {ENV_W} {ENV_H}" width={ENV_W} height={ENV_H} aria-label="Envelope shape">
        <line x1={env.keyUp} x2={env.keyUp} y1="0" y2={ENV_H} class="keyup" />
        <polyline points={env.points} />
        {#each env.marks as m (m.label)}<text x={m.x} y="11">{m.label}</text>{/each}
      </svg>
      <small class="caption">Key held until the dotted line, then release</small>
    </div>
  </div>

  {#if info}
    <div class="info" role="note"><b>{info.title}.</b> {info.text}</div>
  {/if}

  <div class="keyboard-row">
    <div class="octave">
      <button onclick={() => (octave = Math.max(0, octave - 1))} title="Octave down (Z)">− Z</button>
      <span>C{octave}–C{octave + 2}</span>
      <button onclick={() => (octave = Math.min(4, octave + 1))} title="Octave up (X)">X +</button>
      <span class="target" role="radiogroup" aria-label="Keyboard plays">
        Plays:
        {#each [['bass', 'Bass synth'], ['acid', 'Acid']] as [id, label] (id)}
          <button
            role="radio"
            aria-checked={session.keyboardTarget === id}
            class={{ active: session.keyboardTarget === id }}
            onclick={() => {
              session.allNotesOff();
              session.keyboardTarget = id as 'bass' | 'acid';
            }}>{label}</button
          >
        {/each}
      </span>
    </div>
    <div class="keyboard" role="group" aria-label="Keyboard">
      {#each keys as k (k.midi)}
        <button
          class={['key', k.black ? 'black' : 'white', { down: session.heldNotes.includes(k.midi) }]}
          style:left="calc({k.white} * var(--kw) {k.black ? '+ var(--kw) * 0.2' : ''})"
          onpointerdown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            void session.noteOn(k.midi);
          }}
          onpointerup={() => session.noteOff(k.midi)}
          onpointercancel={() => session.noteOff(k.midi)}
          aria-label={midiToName(k.midi)}
          tabindex="-1"
        >
          <span class="klabel">{k.label}</span>
          {#if !k.black && k.midi % 12 === 0}<span class="cname">{midiToName(k.midi)}</span>{/if}
        </button>
      {/each}
    </div>
    <p class="hint">Play with your computer keys: <b>A S D F G H J K</b> = white keys, <b>W E T Y U</b> = black, Z / X = octave. On Acid: hold one key and press another to slide; Shift = accent. Your Casio has no MIDI, so this is the keyboard for now.</p>
  </div>

  <div class="challenge">
    <h4>Ear challenge: which knob changed?</h4>
    <p class="hint">
      A plays your current sound, B the same sound with one knob moved a lot. Listen to both and pick the knob.
      {#if score.total}<b>Score: {score.right} / {score.total}</b>{/if}
    </p>
    <div class="row">
      <button class="go" onclick={newChallenge}>{challenge ? 'Next challenge' : 'Start challenge'}</button>
      {#if challenge}
        <button onclick={() => session.playPhrase(challenge!.a)}>▶ A (yours)</button>
        <button onclick={() => session.playPhrase(challenge!.b)}>▶ B</button>
      {/if}
    </div>
    {#if challenge}
      <div class="row">
        {#each CHALLENGE_KNOBS as k (k.id)}
          <button
            class={{ right: !!answer && k.id === challenge.knob, wrong: answer === k.id && k.id !== challenge.knob }}
            disabled={!!answer}
            onclick={() => guess(k.id)}>{k.label}</button
          >
        {/each}
      </div>
      {#if answer}
        <p class={['result', answer === challenge.knob ? 'ok' : 'no']}>
          {answer === challenge.knob ? 'Right!' : 'Not quite.'}
          {challenge.explanation}
          <button class="link" onclick={() => (session.patch = { ...challenge!.b })}>Keep B's sound</button>
        </p>
      {/if}
    {/if}
  </div>
</section>

<style>
  .synth {
    background: var(--panel);
    border-radius: 10px;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }
  header {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    color: var(--accent);
  }
  h3 span {
    color: var(--muted);
    font-weight: 400;
  }
  h4 {
    margin: 0;
    font-size: 0.9rem;
  }
  h4 small {
    color: var(--muted);
    font-weight: 400;
  }
  .sounds {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
  }
  .sounds .active {
    background: #b388ff;
    color: #111;
  }
  .flow {
    display: flex;
    gap: 0.6rem;
    align-items: stretch;
    flex-wrap: wrap;
  }
  .stage {
    flex: 1 1 15rem;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    background: var(--cell);
    border-radius: 8px;
    padding: 0.7rem;
  }
  .arrow {
    align-self: center;
    color: var(--muted);
    font-size: 1.3rem;
  }
  .knobs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
    gap: 0.5rem 0.8rem;
  }
  .waves {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0.3rem;
  }
  .wave {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.1rem;
    font-size: 0.7rem;
    padding: 0.3rem 0.1rem;
  }
  .wave path {
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
  }
  .wave.active {
    background: #b388ff;
    color: #111;
  }
  canvas {
    width: 100%;
    height: auto;
    background: #0b0d11;
    border-radius: 6px;
  }
  .caption {
    color: var(--muted);
    font-size: 0.7rem;
  }
  .key.green,
  .key.purple {
    font-weight: 700;
  }
  .green {
    color: #4ade80;
  }
  .purple {
    color: #b388ff;
  }
  .env {
    width: 100%;
    height: auto;
    background: #0b0d11;
    border-radius: 6px;
  }
  .env polyline {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
  }
  .env .keyup {
    stroke: rgba(255, 255, 255, 0.3);
    stroke-dasharray: 3 3;
  }
  .env text {
    fill: var(--muted);
    font-size: 9px;
    text-anchor: middle;
  }
  .info {
    font-size: 0.85rem;
    line-height: 1.5;
    padding: 0.6rem 0.8rem;
    border-left: 3px solid #b388ff;
    background: var(--cell);
    border-radius: 0 6px 6px 0;
    min-height: 3em;
  }
  .keyboard-row {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .octave {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .target {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    margin-left: 1rem;
  }
  .target .active {
    background: #b388ff;
    color: #111;
  }
  .keyboard {
    --kw: 2.3rem;
    position: relative;
    height: 7rem;
    width: calc(15 * var(--kw));
    max-width: 100%;
    overflow: hidden;
    user-select: none;
    touch-action: none;
  }
  .key {
    position: absolute;
    top: 0;
    padding: 0 0 0.3rem;
    border-radius: 0 0 5px 5px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    align-items: center;
    font-size: 0.65rem;
  }
  .key.white {
    width: calc(var(--kw) - 2px);
    height: 100%;
    background: #e8e8ea;
    color: #555;
    z-index: 1;
  }
  .key.black {
    width: calc(var(--kw) * 0.6);
    height: 60%;
    background: #1a1c22;
    color: #aaa;
    border: 1px solid #000;
    z-index: 2;
  }
  .key.down {
    background: #b388ff;
    color: #111;
  }
  .cname {
    font-weight: 700;
    color: #222;
  }
  .hint {
    margin: 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
  .hint b {
    color: var(--text);
  }
  .challenge {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border-top: 1px solid var(--line);
    padding-top: 0.8rem;
  }
  .row {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .go {
    background: var(--accent);
    color: #111;
    font-weight: 700;
  }
  .right {
    background: var(--accent) !important;
    color: #111 !important;
    opacity: 1 !important;
  }
  .wrong {
    background: var(--hot) !important;
    color: #111 !important;
    opacity: 1 !important;
  }
  button:disabled {
    opacity: 0.5;
  }
  .result {
    margin: 0;
    font-size: 0.85rem;
    line-height: 1.5;
  }
  .result.ok {
    color: var(--accent);
  }
  .result.no {
    color: var(--warn);
  }
  .link {
    background: none;
    border: none;
    padding: 0;
    color: var(--text);
    text-decoration: underline;
    cursor: pointer;
    margin-left: 0.4rem;
  }
</style>
