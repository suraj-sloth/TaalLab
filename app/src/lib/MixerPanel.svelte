<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import Knob from './Knob.svelte';
  import { TRACKS } from './presets';
  import { DELAY_CHOICES } from '../audio/engine';

  let { session }: { session: GrooveSession } = $props();

  const panText = (v: number) => (Math.abs(v) < 0.02 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`);
</script>

<section class="mixer">
  <header>
    <h3>Mixer <span>· place each sound left/right, and send it to the shared reverb and delay</span></h3>
  </header>

  <div class="strips">
    {#each TRACKS as t (t.id)}
      <div class={['strip', { dim: !session.isAudible(t.id) }]}>
        <b>{t.name}</b>
        <label title="Pan: where the sound sits between the left and right speakers">
          <span>Pan <i>{panText(session.pan[t.id])}</i></span>
          <input type="range" min="-1" max="1" step="0.01" bind:value={session.pan[t.id]} ondblclick={() => (session.pan[t.id] = 0)} />
        </label>
        <label title="Reverb send: how much of this track goes into the reverb (the room)">
          <span>Reverb <i>{Math.round(session.reverbSend[t.id] * 100)}</i></span>
          <input type="range" min="0" max="1" step="0.01" bind:value={session.reverbSend[t.id]} />
        </label>
        <label title="Delay send: how much of this track goes into the echo">
          <span>Delay <i>{Math.round(session.delaySend[t.id] * 100)}</i></span>
          <input type="range" min="0" max="1" step="0.01" bind:value={session.delaySend[t.id]} />
        </label>
      </div>
    {/each}
  </div>

  <div class="fx">
    <div class="box">
      <h4>Reverb</h4>
      <Knob label="Size" bind:value={session.fx.reverbSize} min={0.3} max={6} log format={(v) => `${v.toFixed(1)} s`} />
      <p class="muted">
        A space for the sound: short = a small room, long = a hall or cave. Everything shares one reverb, so the mix
        sounds like it's in the same place. The lows are filtered out of it so the kick and bass stay tight.
      </p>
    </div>
    <div class="box">
      <h4>Delay</h4>
      <label class="sel">
        Time
        <select bind:value={session.fx.delayBeats}>
          {#each DELAY_CHOICES as d (d.beats)}<option value={d.beats}>{d.label}</option>{/each}
        </select>
      </label>
      <Knob label="Feedback" bind:value={session.fx.delayFeedback} min={0} max={0.9} format={(v) => `${Math.round(v * 100)}%`} />
      <p class="muted">
        Echoes in time with the beat (the time follows the BPM), bouncing left and right. Dotted 1/8 is the classic
        dance-music echo: it falls between the 16ths and makes a simple line sound busier. More feedback = more repeats.
      </p>
    </div>
  </div>
  <p class="muted">
    Mixing tip: keep the kick and bass in the centre and dry (no reverb), and spread hats, chords and vocals out. Double-click
    a pan slider to centre it.
  </p>
</section>

<style>
  .mixer {
    background: var(--panel);
    border-radius: 10px;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    color: #7bdff2;
  }
  h3 span {
    color: var(--muted);
    font-weight: 400;
  }
  h4 {
    margin: 0;
    font-size: 0.9rem;
  }
  .strips {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(8.5rem, 1fr));
    gap: 0.5rem;
  }
  .strip {
    background: var(--cell);
    border-radius: 8px;
    padding: 0.5rem 0.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.8rem;
    transition: opacity 0.15s;
  }
  .strip.dim {
    opacity: 0.4;
  }
  .strip label {
    display: flex;
    flex-direction: column;
  }
  .strip label span {
    display: flex;
    justify-content: space-between;
    color: var(--muted);
  }
  .strip i {
    font-style: normal;
    color: var(--text);
  }
  .fx {
    display: flex;
    gap: 0.6rem;
    flex-wrap: wrap;
  }
  .box {
    flex: 1 1 18rem;
    background: var(--cell);
    border-radius: 8px;
    padding: 0.7rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .sel {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    font-size: 0.85rem;
  }
  .muted {
    color: var(--muted);
    margin: 0;
    font-size: 0.8rem;
  }
</style>
