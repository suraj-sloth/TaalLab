<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import { PRESETS } from './presets';

  let { session }: { session: GrooveSession } = $props();

  const swingFeel = $derived(
    session.swing <= 52 ? 'straight' : session.swing < 60 ? 'light bounce' : session.swing < 68 ? 'shuffle (UKG)' : 'heavy shuffle',
  );
</script>

<section class="transport">
  <div class="buttons">
    <button class={['play', { on: session.playing }]} onclick={() => session.togglePlay()} title="Space bar also works">
      {session.playing ? '❚❚ Pause' : session.paused ? '▶ Resume' : '▶ Play'}
    </button>
    <button
      class="stop"
      onclick={() => session.stop()}
      disabled={!session.playing && !session.paused}
      title="Stop and go back to the start">■ Stop</button
    >
  </div>

  <label class="control">
    <span>Tempo <b>{session.bpm}</b> BPM</span>
    <input type="range" min="60" max="160" bind:value={session.bpm} />
  </label>

  <label class="control">
    <span>Swing <b>{session.swing}%</b> · {swingFeel}</span>
    <input type="range" min="50" max="75" bind:value={session.swing} />
  </label>

  <label class="control">
    <span>
      Drive <b>{Math.round(session.drive * 100)}%</b>
      <span class={['rust', session.rustStatus.replace(' ', '-')]} title="This effect runs in Rust, compiled to WebAssembly"
        >Rust · {session.rustStatus}</span
      >
    </span>
    <input type="range" min="0" max="1" step="0.01" bind:value={session.drive} />
  </label>

  <div class="presets">
    {#each PRESETS as p (p.id)}
      <button class={{ active: session.presetId === p.id }} onclick={() => session.loadPreset(p)}>{p.name}</button>
    {/each}
    <button class="ghost" onclick={() => session.clear()}>Clear</button>
  </div>
</section>

<style>
  .transport {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 1.25rem;
    padding: 1rem;
    background: var(--panel);
    border-radius: 10px;
  }
  .buttons {
    display: flex;
    gap: 0.4rem;
  }
  .stop:disabled {
    opacity: 0.4;
  }
  .play {
    min-width: 7.5rem;
    font-size: 1.05rem;
    font-weight: 700;
    background: var(--accent);
    color: #111;
  }
  .play.on {
    background: var(--warn);
  }
  .control {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    font-size: 0.85rem;
    color: var(--muted);
    min-width: 12rem;
  }
  .control b {
    color: var(--text);
  }
  .rust {
    margin-left: 0.4rem;
    padding: 0.05rem 0.4rem;
    border-radius: 999px;
    font-size: 0.7rem;
    border: 1px solid var(--line);
  }
  .rust.ready {
    border-color: #f97316;
    color: #f97316;
  }
  .rust.unavailable {
    color: var(--hot);
  }
  .presets {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    margin-left: auto;
  }
  .presets button.active {
    background: var(--accent);
    color: #111;
  }
  .ghost {
    background: transparent;
    border: 1px solid var(--line);
  }
</style>
