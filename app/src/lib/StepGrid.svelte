<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import { TRACKS } from './presets';
  import { STEPS } from '../audio/scheduler';
  import type { TrackId } from '../audio/engine';
  import { splitAcidWord } from '../audio/acid';
  import { parseChord } from '../audio/theory';

  let { session }: { session: GrooveSession } = $props();

  const stepIndexes = Array.from({ length: STEPS }, (_, i) => i);

  const rows = $derived(
    TRACKS.map((track) => ({ track, cells: session.cells(track.id), exact: session.isGridExact(track.id) })),
  );

  function onCell(e: MouseEvent, track: TrackId, step: number) {
    // Shift+click = next note/bol, Alt+click = previous (bass and tabla rows).
    if (e.metaKey || e.ctrlKey) session.editCell(track, step, 'mark');
    else if (e.shiftKey) session.editCell(track, step, 'up');
    else if (e.altKey) session.editCell(track, step, 'down');
    else session.editCell(track, step, 'toggle');
  }

  function label(track: TrackId, value: string): string {
    if (track === 'bass') return value === 'x' ? 'A1' : value.toUpperCase();
    if (track === 'tabla') return value;
    if (track === 'acid') {
      const w = splitAcidWord(value);
      return `${w.base === 'x' ? 'A1' : w.base.toUpperCase()}${w.accent ? '^' : ''}${w.slide ? '-' : ''}`;
    }
    if (track === 'chords') return parseChord(value, session.key)?.name ?? value;
    if (track === 'lead') return value.toUpperCase();
    if (track === 'vox') return value === 'x' ? 'all' : value;
    return '';
  }

  const marks = (track: TrackId, value: string) => (track === 'acid' && value ? splitAcidWord(value) : { accent: false, slide: false });
</script>

<section class="grid">
  <div class="row header">
    <div class="label"></div>
    <div class="cells">
      {#each stepIndexes as i (i)}
        <div class={['num', { beat: i % 4 === 0, now: session.currentStep === i }]}>
          {i % 4 === 0 ? i / 4 + 1 : '·'}
        </div>
      {/each}
    </div>
  </div>

  {#each rows as { track, cells, exact } (track.id)}
    <div class={['row', { dim: !session.isAudible(track.id) }]}>
      <div class="label">
        <button
          class={['name', { selected: session.selectedTrack === track.id }]}
          onclick={() => (session.selectedTrack = track.id)}
          >{track.name}{#if !exact}<span
              class="codebadge"
              title="This row uses code-only features (randomness, alternation or finer timing). The grid shows what plays in the current bar. Clicking a cell turns it into a plain 16-step pattern."
              >code</span
            >{/if}</button
        >
        <button
          class={['small', { mute: session.muted[track.id] }]}
          title="Mute"
          onclick={() => (session.muted[track.id] = !session.muted[track.id])}>M</button
        >
        <button
          class={['small', { solo: session.soloed[track.id] }]}
          title="Solo: hear only this layer"
          onclick={() => (session.soloed[track.id] = !session.soloed[track.id])}>S</button
        >
        <input class="vol" type="range" min="0" max="1" step="0.01" title="Volume" bind:value={session.volume[track.id]} />
      </div>
      <div class="cells">
        {#each cells as cell, i (i)}
          <button
            class={[
              'cell',
              track.id,
              {
                on: cell.on,
                beat: i % 4 === 0,
                now: session.currentStep === i,
                off: cell.offGrid,
                acc: cell.on && marks(track.id, cell.value).accent,
                slide: cell.on && marks(track.id, cell.value).slide,
              },
            ]}
            onclick={(e) => onCell(e, track.id, i)}
            aria-label="{track.name} step {i + 1}{cell.on ? ': ' + cell.value : ''}"
            title={cell.offGrid ? 'The code plays finer timing or several hits here' : undefined}
          >
            {#if cell.on}<span class="note">{label(track.id, cell.value)}</span>{/if}
          </button>
        {/each}
      </div>
    </div>
  {/each}

  <p class="hint">
    Click a cell to toggle it. The grid and the code below stay in sync. Shift+click = next note/bol/chord/slice,
    Alt+click = previous (lead notes and chords stay in the key). Acid row: Ctrl/⌘+click cycles accent (^) and slide
    (-). A chord placed from the grid lasts one step (a stab): write held chords in code, e.g. chords "&lt;i iv&gt;".
  </p>
</section>

<style>
  .grid {
    background: var(--panel);
    border-radius: 10px;
    padding: 1rem;
    overflow-x: auto;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    margin-bottom: 0.4rem;
    transition: opacity 0.15s;
  }
  .row.dim {
    opacity: 0.35;
  }
  .label {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    width: 17rem;
    flex-shrink: 0;
  }
  .name {
    width: 6.5rem;
    text-align: left;
    background: transparent;
    border: 1px solid transparent;
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }
  .name.selected {
    border-color: var(--accent);
    color: var(--accent);
  }
  .codebadge {
    font-size: 0.6rem;
    padding: 0 0.3rem;
    border-radius: 999px;
    border: 1px solid #f97316;
    color: #f97316;
  }
  .small {
    width: 1.9rem;
    padding: 0.3rem 0;
    font-size: 0.75rem;
  }
  .small.mute {
    background: var(--hot);
    color: #111;
  }
  .small.solo {
    background: var(--warn);
    color: #111;
  }
  .vol {
    width: 5rem;
  }
  .cells {
    display: grid;
    grid-template-columns: repeat(16, 2.5rem);
    gap: 0.25rem;
  }
  .num {
    text-align: center;
    font-size: 0.75rem;
    color: var(--muted);
  }
  .num.beat {
    color: var(--text);
    font-weight: 700;
  }
  .num.now {
    color: var(--accent);
  }
  .cell {
    height: 2.4rem;
    padding: 0;
    border-radius: 6px;
    background: var(--cell);
    border: 1px solid transparent;
    position: relative;
    overflow: hidden;
  }
  /* Darker cells mark the start of each beat, so bars and beats are easy to count. */
  .cell.beat {
    background: var(--cell-beat);
  }
  .cell.now {
    border-color: var(--text);
  }
  .cell.on.kick { background: #ff7a45; }
  .cell.on.clap { background: #ffd166; }
  .cell.on.hat { background: #7bdff2; }
  .cell.on.openhat { background: #4ea8de; }
  .cell.on.bass { background: #b388ff; }
  .cell.on.tabla { background: #f4a261; }
  .cell.on.acid { background: #c6e94b; }
  .cell.on.chords { background: #f78fb3; }
  .cell.on.lead { background: #63e6be; }
  .cell.on.vox { background: #ffa8e2; }
  /* Accent: a bright inner ring. Slide: a bar running into the next step. */
  .cell.on.acc {
    box-shadow: inset 0 0 0 2px #fff;
  }
  .cell.on.slide::after {
    content: '';
    position: absolute;
    right: -0.3rem;
    top: 45%;
    width: 0.9rem;
    height: 4px;
    border-radius: 2px;
    background: #c6e94b;
  }
  .cell.slide {
    overflow: visible;
    z-index: 1;
  }
  .cell.on.now {
    filter: brightness(1.35);
  }
  /* Several hits or finer timing from the code: a dashed inner outline. */
  .cell.on.off {
    outline: 2px dashed rgba(0, 0, 0, 0.55);
    outline-offset: -4px;
  }
  .note {
    font-size: 0.65rem;
    font-weight: 700;
    color: #111;
  }
  .hint {
    margin: 0.75rem 0 0;
    font-size: 0.8rem;
    color: var(--muted);
  }
</style>
