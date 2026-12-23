<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import { formatTime } from './groove.svelte';
  import { barSeconds } from '../audio/scheduler';
  import { partAt, songBars } from '../live/program';

  let { session }: { session: GrooveSession } = $props();

  const program = $derived(session.program);
  const total = $derived(songBars(program));
  const bar = $derived(Math.max(0, session.songBar));
  const part = $derived(partAt(program, bar));
  /** Playhead position: the bar plus how far through it the step is. */
  const head = $derived(total ? (bar + Math.max(0, session.currentStep) / 16) / total : 0);
  const phraseMarks = $derived(Array.from({ length: Math.floor((total - 1) / 8) }, (_, i) => (i + 1) * 8));

  // Same scene → same colour, so repeated sections are easy to spot.
  const COLORS = ['#4ea8de', '#b388ff', '#ff7a45', '#f4a261', '#7bdff2', '#ffd166', '#4ade80'];
  const color = (scene: string) => COLORS[program.sceneNames.indexOf(scene) % COLORS.length];
</script>

{#if program.song}
  <section class="song">
    <header>
      <h3>Song</h3>
      <span class="pos">
        Bar <b>{bar + 1}</b> / {total}
        {#if part}· <b>{part.scene}</b> bar {bar - part.start + 1} of {part.bars}{/if}
        · {formatTime(bar * barSeconds(session.bpm))} / {session.songDuration()}
      </span>
      {#if session.queuedJump !== null}<span class="queued">jumping to bar {session.queuedJump + 1} on the next bar</span>{/if}
      <label class="toggle" title="Keep repeating the section that's playing (to work on it)">
        <input type="checkbox" bind:checked={session.loopSection} /> Loop section
      </label>
      <label class="toggle" title="Start again at the end instead of stopping">
        <input type="checkbox" bind:checked={session.loopSong} /> Loop song
      </label>
    </header>

    <div class="timeline">
      {#each program.song as p, i (i)}
        <button
          class={['part', { current: part === p }]}
          style:flex-grow={p.bars}
          style:--c={color(p.scene)}
          onclick={() => session.jumpTo(p.start)}
          title="{p.scene}: bars {p.start + 1}–{p.start + p.bars}. Click to {session.playing ? 'jump here on the next bar' : 'start here'}"
        >
          <span class="name">{p.scene}</span>
          <span class="bars">{p.bars}</span>
        </button>
      {/each}
      {#each phraseMarks as m (m)}
        <span class="phrase" style:left="{(m / total) * 100}%" title="Bar {m + 1}: start of an 8-bar phrase"></span>
      {/each}
      {#if session.playing || session.paused || session.startBar > 0}
        <span class="head" style:left="{head * 100}%"></span>
      {/if}
    </div>
    <p class="hint">
      Click a section to start there (or jump to it while playing). Thin lines mark 8-bar phrases. Space = play/pause, Stop
      = back to the start.
    </p>
  </section>
{:else if program.sceneNames.length}
  <section class="song">
    <header>
      <h3>Scenes</h3>
      <div class="tabs">
        {#each program.sceneNames as name (name)}
          <button
            class={['tab', { current: session.viewScene === name, queued: session.queuedScene === name }]}
            style:--c={color(name)}
            onclick={() => session.selectScene(name)}>{name}</button
          >
        {/each}
      </div>
      {#if session.queuedScene}<span class="queued">{session.queuedScene} starts on the next bar</span>{/if}
    </header>
    <p class="hint">
      Looping one scene. Click another to switch on the next bar, or add a line like
      <code>song "{program.sceneNames.map((n) => n + '*8').join(' ')}"</code> to arrange them into a track.
    </p>
  </section>
{/if}

<style>
  .song {
    background: var(--panel);
    border-radius: 10px;
    padding: 0.8rem 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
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
  .pos {
    font-size: 0.85rem;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .pos b {
    color: var(--text);
  }
  .queued {
    font-size: 0.8rem;
    color: var(--warn);
  }
  .toggle {
    font-size: 0.8rem;
    color: var(--muted);
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }
  .toggle:first-of-type {
    margin-left: auto;
  }
  .timeline {
    position: relative;
    display: flex;
    gap: 2px;
    height: 2.6rem;
  }
  .part {
    flex-basis: 0;
    min-width: 0;
    padding: 0.2rem 0.4rem;
    border-radius: 5px;
    background: color-mix(in srgb, var(--c) 30%, var(--cell));
    border: 1px solid color-mix(in srgb, var(--c) 50%, transparent);
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    overflow: hidden;
    text-align: left;
  }
  .part.current {
    background: color-mix(in srgb, var(--c) 60%, var(--cell));
    border-color: var(--c);
  }
  .name {
    font-size: 0.8rem;
    font-weight: 700;
    white-space: nowrap;
  }
  .bars {
    font-size: 0.7rem;
    color: var(--muted);
  }
  .part.current .bars {
    color: var(--text);
  }
  .phrase {
    position: absolute;
    top: -3px;
    bottom: -3px;
    width: 1px;
    background: rgba(255, 255, 255, 0.25);
    pointer-events: none;
  }
  .head {
    position: absolute;
    top: -5px;
    bottom: -5px;
    width: 2px;
    background: var(--text);
    box-shadow: 0 0 6px var(--text);
    pointer-events: none;
  }
  .tabs {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .tab {
    border: 1px solid color-mix(in srgb, var(--c) 50%, transparent);
  }
  .tab.current {
    background: color-mix(in srgb, var(--c) 60%, var(--cell));
    border-color: var(--c);
  }
  .tab.queued {
    border-style: dashed;
    border-color: var(--warn);
  }
  .hint {
    margin: 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
  code {
    background: var(--cell);
    padding: 0.05rem 0.3rem;
    border-radius: 4px;
  }
</style>
