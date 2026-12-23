<script lang="ts">
  import type { GrooveSession } from './groove.svelte';

  let { session }: { session: GrooveSession } = $props();

  function onKey(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      session.applyCode();
    }
  }

  const status = $derived(
    session.errors.length
      ? { text: 'Not applied: fix the error below. The old groove keeps playing.', kind: 'error' }
      : session.dirty
        ? { text: 'Edited. Press Ctrl+Enter (⌘+Enter) to apply', kind: 'dirty' }
        : session.queued
          ? { text: 'Queued: starts on the next bar', kind: 'queued' }
          : { text: 'Playing this code', kind: 'ok' },
  );
</script>

<section class="code">
  <header>
    <h3>Live code</h3>
    <span class={['status', status.kind]} role="status">{status.text}</span>
    <button class="apply" onclick={() => session.applyCode()} title="Ctrl+Enter / ⌘+Enter">Apply ⏎</button>
  </header>

  <textarea
    bind:value={session.code}
    onkeydown={onKey}
    spellcheck="false"
    autocapitalize="off"
    autocomplete="off"
    rows={Math.max(6, session.code.split('\n').length + 1)}
    aria-label="Live code"
  ></textarea>

  {#if session.errors.length}
    <ul class="errors">
      {#each session.errors as err (err.line + ':' + err.col)}
        <li>Line {err.line}, col {err.col}: {err.message}</li>
      {/each}
    </ul>
  {/if}

  <details>
    <summary>Cheat sheet</summary>
    <div class="sheet">
      <div>
        <h4>Tracks</h4>
        <p><code>kick</code> <code>clap</code> <code>hat</code> <code>oh</code> (open hat) <code>bass</code> <code>tabla</code> <code>acid</code> <code>chords</code> <code>lead</code> <code>vox</code></p>
        <p>One line each: <code>kick "x ~ x ~"</code>. Missing tracks are silent. <code>//</code> starts a comment.</p>
      </div>
      <div>
        <h4>Steps (one bar = one cycle)</h4>
        <p><code>x ~ x ~</code> 4 steps, <code>~</code> = rest</p>
        <p><code>[x x] x</code> <code>[ ]</code> squeezes a group into one step</p>
        <p><code>x*4</code> repeat within the step</p>
        <p><code>x!3 ~</code> repeat as separate steps (= <code>x x x ~</code>)</p>
        <p><code>[x, ~ x]</code> <code>,</code> layers patterns</p>
      </div>
      <div>
        <h4>Change it up</h4>
        <p><code>x(3,8)</code> Euclidean: 3 hits spread over 8 (try 5,8 and 7,16)</p>
        <p><code>x(3,8,2)</code> rotated by 2</p>
        <p><code>x?</code> <code>x?0.3</code> random drop (50% / 30%), new every bar</p>
        <p><code>&lt;a b c&gt;</code> a different choice each bar</p>
      </div>
      <div>
        <h4>Song mode</h4>
        <p><code>scene drop</code> starts a section; lines after it belong to it</p>
        <p>Lines before the first scene play in every scene (unless the scene sets that track)</p>
        <p><code>song "intro*8 drop*16"</code> arranges scenes; <code>*n</code> = n bars</p>
      </div>
      <div>
        <h4>Notes and bols</h4>
        <p>bass: <code>a1 c2 f#1 eb2</code> (<code>x</code> = A1)</p>
        <p>acid: notes plus <code>^</code> accent, <code>-</code> slide: <code>a1 c2^ a2- g1</code></p>
        <p>tabla: <code>dha dhin dhi na ta tin tun ti te ra re tit ge ghe ga ke ka ki kat</code></p>
      </div>
      <div>
        <h4>Harmony and samples</h4>
        <p><code>key "a minor"</code> sets the key (minor, major, dorian, phrygian)</p>
        <p>chords: names <code>am7 fmaj7 dm9 g</code> or, with a key, numerals <code>i iv v vi7</code></p>
        <p>lead: notes with an octave <code>a4 c5 e5</code>; layer notes with <code>[a4, c5]</code></p>
        <p>vox: slices of your sample <code>s1 s2 s3</code>, <code>x</code> = all of it</p>
      </div>
    </div>
  </details>
</section>

<style>
  .code {
    background: var(--panel);
    border-radius: 10px;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  header {
    display: flex;
    align-items: center;
    gap: 0.9rem;
    flex-wrap: wrap;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    color: var(--accent);
  }
  .status {
    font-size: 0.8rem;
    color: var(--muted);
  }
  .status.dirty,
  .status.queued {
    color: var(--warn);
  }
  .status.error {
    color: var(--hot);
  }
  .apply {
    margin-left: auto;
    background: var(--accent);
    color: #111;
    font-weight: 700;
  }
  textarea {
    width: 100%;
    box-sizing: border-box;
    font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--text);
    background: #0b0d11;
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 0.75rem;
    resize: vertical;
    tab-size: 2;
  }
  textarea:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .errors {
    margin: 0;
    padding-left: 1.2rem;
    color: var(--hot);
    font-size: 0.85rem;
    font-family: ui-monospace, Menlo, monospace;
  }
  details {
    font-size: 0.85rem;
  }
  summary {
    cursor: pointer;
    color: var(--muted);
  }
  .sheet {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
    gap: 0.5rem 1.25rem;
    margin-top: 0.5rem;
  }
  h4 {
    margin: 0.3rem 0;
    font-size: 0.85rem;
  }
  .sheet p {
    margin: 0.2rem 0;
    line-height: 1.5;
  }
  code {
    background: var(--cell);
    padding: 0.05rem 0.3rem;
    border-radius: 4px;
    font-size: 0.8rem;
  }
</style>
