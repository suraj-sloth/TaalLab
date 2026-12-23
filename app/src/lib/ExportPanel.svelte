<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import type { BitDepth } from '../audio/wav';
  import { SONG_TAIL_S } from './groove.svelte';
  import { songBars } from '../live/program';

  let { session }: { session: GrooveSession } = $props();

  let choice = $state<number | 'song'>(4);
  const total = $derived(songBars(session.program));
  // Without a song line, "song" isn't available: fall back to a loop.
  const bars = $derived(choice === 'song' && !total ? 4 : choice);
  let bitDepth = $state<BitDepth>(24);
  let busy = $state(false);
  let status = $state('');

  const seconds = $derived(((60 / session.bpm) * 4 * (bars === 'song' ? total : bars) + (bars === 'song' ? SONG_TAIL_S : 0)).toFixed(1));

  async function exportWav() {
    busy = true;
    status = 'Rendering…';
    try {
      const started = performance.now();
      const blob = await session.exportWav(bars, bitDepth);
      const name = session.exportName(bars);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const ms = Math.round(performance.now() - started);
      status = `Saved ${name} (${(blob.size / 1024 / 1024).toFixed(1)} MB, rendered in ${ms} ms)`;
    } catch (err) {
      console.error(err);
      status = `Export failed: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      busy = false;
    }
  }
</script>

<section class="export">
  <h3>Export WAV</h3>
  <label>
    Length
    <select bind:value={choice}>
      {#if total}<option value="song">Whole song ({total} bars)</option>{/if}
      {#each [1, 2, 4, 8, 16] as n (n)}
        <option value={n}>{n} bar loop{session.viewScene ? ` of ${session.viewScene}` : ''}</option>
      {/each}
    </select>
  </label>
  <label>
    Quality
    <select bind:value={bitDepth}>
      <option value={16}>16-bit (CD)</option>
      <option value={24}>24-bit (studio, best for Ableton)</option>
      <option value={32}>32-bit float</option>
    </select>
  </label>
  <button class="go" onclick={exportWav} disabled={busy}>{busy ? 'Rendering…' : '⤓ Export WAV'}</button>
  <span class="info"
    >{seconds} s {bars === 'song' ? 'track: starts from silence, ends with a 2 s tail' : 'seamless loop'} · 44.1 kHz stereo · includes
    mute/solo, volumes, synth sound and Drive</span
  >
  {#if status}<p class="status" role="status">{status}</p>{/if}
</section>

<style>
  .export {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.9rem;
    padding: 1rem;
    background: var(--panel);
    border-radius: 10px;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    color: var(--accent);
  }
  label {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    font-size: 0.85rem;
    color: var(--muted);
  }
  select {
    font: inherit;
    color: var(--text);
    background: var(--cell);
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 0.3rem 0.4rem;
  }
  .go {
    background: var(--accent);
    color: #111;
    font-weight: 700;
  }
  .go:disabled {
    opacity: 0.6;
    cursor: wait;
  }
  .info {
    font-size: 0.8rem;
    color: var(--muted);
  }
  .status {
    flex-basis: 100%;
    margin: 0;
    font-size: 0.85rem;
  }
</style>
