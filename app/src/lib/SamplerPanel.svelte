<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import Knob from './Knob.svelte';
  import { SLICE_COUNTS, waveformPeaks } from '../audio/sampler';

  let { session }: { session: GrooveSession } = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  let fileInput = $state<HTMLInputElement | null>(null);
  let dragging = $state(false);
  let level = $state(0);
  let playing = $state<number | 'all' | null>(null);

  const buffer = $derived(session.sampleBuffer);
  const slices = $derived(session.slices);

  // Waveform with slice markers. Redrawn when the sample or the slices change.
  $effect(() => {
    const c = canvas;
    const b = buffer;
    const s = slices;
    const reverse = session.sampleSettings.reverse;
    if (!c) return;
    const w = (c.width = c.clientWidth * devicePixelRatio);
    const h = (c.height = c.clientHeight * devicePixelRatio);
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    if (!b) return;
    const { min, max } = waveformPeaks(b, w);
    g.fillStyle = '#ffa8e2';
    for (let x = 0; x < w; x++) {
      const i = reverse ? w - 1 - x : x;
      const y0 = ((1 - max[i]) / 2) * h;
      const y1 = ((1 - min[i]) / 2) * h;
      g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
    }
    g.font = `${11 * devicePixelRatio}px system-ui`;
    s.forEach((t, k) => {
      const frac = t / b.duration;
      const x = (reverse ? 1 - frac : frac) * w;
      g.fillStyle = '#ffffff';
      g.fillRect(Math.min(w - 1, x), 0, Math.max(1, devicePixelRatio), h);
      g.fillText(`s${k + 1}`, Math.min(w - 20 * devicePixelRatio, x + 3 * devicePixelRatio), 12 * devicePixelRatio);
    });
  });

  // The mic level meter while recording.
  $effect(() => {
    if (!session.recording) {
      level = 0;
      return;
    }
    let raf = 0;
    const tick = () => {
      level = session.micLevel();
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  });

  // Keep the chop settings with the saved sample.
  $effect(() => {
    void JSON.stringify(session.sampleSettings);
    const t = setTimeout(() => void session.saveSampleSettings(), 500);
    return () => clearTimeout(t);
  });

  function onCanvasClick(e: MouseEvent) {
    if (!buffer || !canvas) return;
    let frac = e.offsetX / canvas.clientWidth;
    if (session.sampleSettings.reverse) frac = 1 - frac;
    const t = frac * buffer.duration;
    let k = 0;
    for (let i = 0; i < slices.length; i++) if (slices[i] <= t) k = i;
    audition(k);
  }

  function audition(which: number | 'all') {
    playing = which;
    void session.auditionSlice(which);
    setTimeout(() => {
      if (playing === which) playing = null;
    }, 250);
  }

  function onFiles(files: FileList | null | undefined) {
    const f = files?.[0];
    if (f) void session.importFile(f);
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = false;
    onFiles(e.dataTransfer?.files);
  }

  function useInPattern() {
    // Every slice once, in order: a starting point to re-arrange.
    const n = Math.min(16, slices.length);
    const words = Array.from({ length: n }, (_, i) => `s${i + 1}`);
    session.setTrackPattern('vox', words.join(' '));
  }
</script>

<section
  class={['sampler', { dragging }]}
  ondragover={(e) => {
    e.preventDefault();
    dragging = true;
  }}
  ondragleave={() => (dragging = false)}
  ondrop={onDrop}
  aria-label="Sampler"
>
  <header>
    <h3>Sampler <span>· your voice, the Casio or any audio file, chopped into slices for the vox track</span></h3>
  </header>

  <div class="actions">
    {#if session.recording}
      <button class="rec on" onclick={() => session.stopRecording()}>■ Stop</button>
      <div class="meter" title="Mic level: keep it out of the red">
        <div class={['bar', { hot: level > 0.9 }]} style:width="{Math.min(100, level * 100)}%"></div>
      </div>
    {:else}
      <button class="rec" onclick={() => session.startRecording()}>● Record</button>
    {/if}
    <button onclick={() => fileInput?.click()} disabled={session.recording}>Import file…</button>
    <input bind:this={fileInput} type="file" accept="audio/*" hidden onchange={(e) => onFiles(e.currentTarget.files)} />
    {#if buffer}
      <button onclick={() => audition('all')}>▶ Whole sample</button>
      <button onclick={useInPattern} title="Write every slice in order on the vox track">Use slices in vox track</button>
      <button class="clear" onclick={() => session.clearSample()}>Remove</button>
    {/if}
  </div>
  {#if session.sampleMessage}<p class="msg">{session.sampleMessage}</p>{/if}

  <div class="wave">
    <canvas bind:this={canvas} onclick={onCanvasClick} aria-label="Waveform: click a slice to hear it"></canvas>
    {#if !buffer}
      <p class="empty">Record something, or drop an audio file here. Then click a slice to hear it.</p>
    {:else}
      <p class="name">{session.sampleName} · {buffer.duration.toFixed(2)} s · {slices.length} slices</p>
    {/if}
  </div>

  {#if buffer}
    <div class="slices">
      {#each slices as _, k (k)}
        <button class={{ playing: playing === k }} onclick={() => audition(k)}>s{k + 1}</button>
      {/each}
    </div>
  {/if}

  <div class="controls">
    <label class="sel">
      Chop
      <select bind:value={session.sampleSettings.chop}>
        <option value="transients">at each hit / syllable</option>
        <option value="equal">into equal slices</option>
      </select>
    </label>
    <label class="sel">
      {session.sampleSettings.chop === 'equal' ? 'Slices' : 'Up to'}
      <select bind:value={session.sampleSettings.slices}>
        {#each SLICE_COUNTS as n (n)}<option value={n}>{n}</option>{/each}
      </select>
    </label>
    <label class="check"><input type="checkbox" bind:checked={session.sampleSettings.reverse} /> Reverse</label>
    <label class="check" title="A new hit cuts off the one still playing"><input type="checkbox" bind:checked={session.sampleSettings.choke} /> Choke</label>
  </div>
  <div class="knobs">
    <Knob label="Pitch" bind:value={session.sampleSettings.pitch} min={-12} max={12} step={1} format={(v) => `${v > 0 ? '+' : ''}${v} st`} />
    <Knob label="Gain" bind:value={session.sampleSettings.gain} min={0} max={2} format={(v) => `${Math.round(v * 100)}%`} />
  </div>

  <p class="muted">
    In code: <code>vox "s1 ~ s3 [s2 s2]"</code>, where <code>x</code> = the whole sample. Pitch works like a record
    sped up: higher is also shorter. Tips: record close to the mic in a quiet room, one short phrase. For the Casio,
    hold the mic near its speaker, or use a USB audio interface into its headphone jack. The sample stays in this
    browser only. Only use other people's recordings with permission (or royalty-free packs) if you release a track.
  </p>
</section>

<style>
  .sampler {
    background: var(--panel);
    border-radius: 10px;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    border: 2px dashed transparent;
  }
  .sampler.dragging {
    border-color: #ffa8e2;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    color: #ffa8e2;
  }
  h3 span {
    color: var(--muted);
    font-weight: 400;
  }
  .actions {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .rec {
    color: var(--hot);
    font-weight: 700;
  }
  .rec.on {
    background: var(--hot);
    color: #111;
  }
  .clear {
    margin-left: auto;
  }
  .meter {
    width: 10rem;
    height: 0.6rem;
    background: var(--cell);
    border-radius: 4px;
    overflow: hidden;
  }
  .bar {
    height: 100%;
    background: var(--accent);
  }
  .bar.hot {
    background: var(--hot);
  }
  .msg {
    margin: 0;
    font-size: 0.85rem;
    color: var(--warn);
  }
  .wave {
    position: relative;
  }
  canvas {
    width: 100%;
    height: 7rem;
    display: block;
    background: var(--cell);
    border-radius: 8px;
    cursor: pointer;
  }
  .empty {
    position: absolute;
    inset: 0;
    margin: 0;
    display: grid;
    place-items: center;
    color: var(--muted);
    font-size: 0.85rem;
    pointer-events: none;
  }
  .name {
    margin: 0.25rem 0 0;
    font-size: 0.78rem;
    color: var(--muted);
  }
  .slices {
    display: flex;
    gap: 0.3rem;
    flex-wrap: wrap;
  }
  .slices button {
    min-width: 2.6rem;
  }
  .slices .playing {
    background: #ffa8e2;
    color: #111;
  }
  .controls {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
    align-items: center;
    font-size: 0.85rem;
  }
  .sel,
  .check {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .knobs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
    gap: 0.5rem 0.8rem;
    max-width: 24rem;
  }
  .muted {
    color: var(--muted);
    margin: 0;
    font-size: 0.8rem;
  }
  code {
    font-size: 0.8rem;
  }
</style>
