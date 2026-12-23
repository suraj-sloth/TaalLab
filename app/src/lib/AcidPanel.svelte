<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import Knob from './Knob.svelte';
  import Scope from './Scope.svelte';
  import { ACID_PRESETS } from '../audio/acid';
  import { makeAcidChallenge, type AcidChallenge } from './challenge';

  let { session }: { session: GrooveSession } = $props();

  const INFO: Record<string, { title: string; text: string }> = {
    wave: {
      title: 'Waveform',
      text: 'The 303 has a switch: sawtooth (bright and buzzy, the usual acid sound) or square (hollower, rubbery). There is no sub, no second oscillator. The character comes from the filter.',
    },
    cutoff: {
      title: 'Cutoff',
      text: 'Where the filter starts cutting the highs. Down = dark, muffled, rubbery. Up = open and bright. Slowly turning this knob over 8 or 16 bars is THE acid performance: the line stays the same, the sound evolves.',
    },
    resonance: {
      title: 'Resonance',
      text: 'Feedback from the filter output back to its input. It boosts a narrow band right at the cutoff, and that peak follows the cutoff as it moves: the "squelch". Near the top the filter almost whistles on its own.',
    },
    envMod: {
      title: 'Env mod',
      text: 'How far each new note opens the filter before it closes again. 0 = every note has the same tone. High = each note starts with a "yow". Slides don\'t restart it: a slid note keeps the closing filter of the note before.',
    },
    decay: {
      title: 'Decay',
      text: 'How fast the filter closes after each note. Short = tight, plucky clicks. Long = slow "wow" sweeps. (Accented notes always use a short decay, as on the original.)',
    },
    accent: {
      title: 'Accent',
      text: 'How much accented notes (^) jump out: louder, plus an extra filter sweep. Accents close together build up, because the circuit charges faster than it drains, so a run of accents gets more and more "wow".',
    },
    dist: {
      title: 'Distortion',
      text: 'Acid producers ran the 303 into distortion pedals and overloaded mixers. This is the same Rust tanh drive as the master Drive, on the acid voice only. Try Screamer.',
    },
  };
  let infoKey = $state<string | null>(null);
  const preset = $derived(ACID_PRESETS.find((p) => p.id === session.acidPresetId));
  const info = $derived(
    infoKey
      ? INFO[infoKey]
      : preset
        ? { title: `Sound: ${preset.name}`, text: preset.description }
        : null,
  );

  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} kHz` : `${Math.round(v)} Hz`);
  const sec = (v: number) => (v >= 1 ? `${v.toFixed(2)} s` : `${Math.round(v * 1000)} ms`);

  // Status: the voice is Rust, so say whether it loaded.
  let ready = $state<boolean | null>(null);
  $effect(() => {
    const id = setInterval(() => (ready = session.acidReady()), 300);
    return () => clearInterval(id);
  });

  // --- Ear challenge: spot the accent / slide ---
  let challenge = $state<AcidChallenge | null>(null);
  let answer = $state<number | null>(null);
  let score = $state({ right: 0, total: 0 });

  function newChallenge() {
    challenge = makeAcidChallenge();
    answer = null;
    void session.playAcidPhrase(challenge.words);
  }

  function guess(step: number) {
    if (!challenge || answer !== null) return;
    answer = step;
    score = { right: score.right + (step === challenge.step ? 1 : 0), total: score.total + 1 };
  }
</script>

<section class="acid">
  <header>
    <h3>Acid Box <span>· TB-303-style voice</span></h3>
    <span
      class={['rust', { ok: ready === true, bad: ready === false }]}
      title="The whole voice (oscillator, ladder filter, envelopes, accent, slide) runs in Rust/WebAssembly"
      >Rust · {ready === null ? 'loads on first play' : ready ? 'ready' : 'unavailable'}</span
    >
    <div class="sounds">
      {#each ACID_PRESETS as p (p.id)}
        <button class={{ active: session.acidPresetId === p.id }} onclick={() => session.loadAcid(p)} onpointerenter={() => (infoKey = null)}
          >{p.name}</button
        >
      {/each}
    </div>
  </header>

  <div class="panel">
    <div class="waves" role="radiogroup" aria-label="Acid waveform">
      {#each [false, true] as sq (sq)}
        <button
          role="radio"
          aria-checked={session.acid.square === sq}
          class={{ active: session.acid.square === sq }}
          onclick={() => (session.acid.square = sq)}
          onpointerenter={() => (infoKey = 'wave')}>{sq ? 'Square' : 'Saw'}</button
        >
      {/each}
    </div>
    <Knob label="Cutoff" bind:value={session.acid.cutoff} min={60} max={5000} log format={hz} onfocus={() => (infoKey = 'cutoff')} />
    <Knob label="Resonance" bind:value={session.acid.resonance} min={0} max={1} format={pct} onfocus={() => (infoKey = 'resonance')} />
    <Knob label="Env mod" bind:value={session.acid.envMod} min={0} max={1} format={pct} onfocus={() => (infoKey = 'envMod')} />
    <Knob label="Decay" bind:value={session.acid.decay} min={0.05} max={2.5} log format={sec} onfocus={() => (infoKey = 'decay')} />
    <Knob label="Accent" bind:value={session.acid.accent} min={0} max={1} format={pct} onfocus={() => (infoKey = 'accent')} />
    <Knob label="Distortion" bind:value={session.acid.dist} min={0} max={1} format={pct} onfocus={() => (infoKey = 'dist')} />
  </div>

  {#if info}<div class="info" role="note"><b>{info.title}.</b> {info.text}</div>{/if}

  <Scope analyser={() => session.acidAnalyser()} />

  <p class="hint">
    Write acid lines on the <code>acid</code> track: <code>acid "a1 c2^ a2- g1"</code>, where <b>^</b> = accent and
    <b>-</b> = slide into the next note. Or play it: set the keyboard (in Synth Anatomy) to <b>Acid</b>, then hold a key
    and press another to slide, and hold <b>Shift</b> for accents.
  </p>

  <div class="challenge">
    <h4>Ear challenge: spot the {challenge?.kind ?? 'accent or slide'}</h4>
    <p class="hint">
      An 8-note phrase with exactly one {challenge ? (challenge.kind === 'accent' ? 'accented note (louder, brighter)' : 'slide (a note that glides into the next, with no new attack)') : 'accent or slide'}. Which step?
      {#if score.total}<b>Score: {score.right} / {score.total}</b>{/if}
    </p>
    <div class="row">
      <button class="go" onclick={newChallenge}>{challenge ? 'Next phrase' : 'Start challenge'}</button>
      {#if challenge}<button onclick={() => session.playAcidPhrase(challenge!.words)}>▶ Play again</button>{/if}
    </div>
    {#if challenge}
      <div class="row">
        {#each challenge.words as _, i (i)}
          <button
            class={{ right: answer !== null && i === challenge.step, wrong: answer === i && i !== challenge.step }}
            disabled={answer !== null}
            onclick={() => guess(i)}>{i + 1}</button
          >
        {/each}
      </div>
      {#if answer !== null}
        <p class={['result', answer === challenge.step ? 'ok' : 'no']}>
          {answer === challenge.step ? 'Right!' : `Not quite: it was step ${challenge.step + 1}.`}
          The phrase was <code>{challenge.words.join(' ')}</code>.
          {challenge.kind === 'slide'
            ? 'Listen for the note that bends in pitch instead of starting fresh.'
            : 'Listen for the note that pokes out, louder and with a brighter "yow".'}
        </p>
      {/if}
    {/if}
  </div>
</section>

<style>
  .acid {
    background: linear-gradient(180deg, #2a2d33, var(--panel));
    border-radius: 10px;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    border-top: 3px solid #c6e94b;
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
    color: #c6e94b;
  }
  h3 span {
    color: var(--muted);
    font-weight: 400;
  }
  h4 {
    margin: 0;
    font-size: 0.9rem;
  }
  .rust {
    padding: 0.05rem 0.45rem;
    border-radius: 999px;
    font-size: 0.7rem;
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .rust.ok {
    border-color: #f97316;
    color: #f97316;
  }
  .rust.bad {
    color: var(--hot);
  }
  .sounds {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
    margin-left: auto;
  }
  .sounds .active,
  .waves .active {
    background: #c6e94b;
    color: #111;
  }
  .panel {
    display: grid;
    grid-template-columns: auto repeat(auto-fill, minmax(8.5rem, 1fr));
    gap: 0.6rem 1rem;
    align-items: end;
    background: #c9ccd1;
    color: #222;
    padding: 0.8rem 1rem;
    border-radius: 8px;
    --muted: #444;
    --text: #111;
  }
  .waves {
    display: flex;
    gap: 0.25rem;
  }
  .waves button {
    background: #2a2d33;
    color: #eee;
  }
  .info {
    font-size: 0.85rem;
    line-height: 1.5;
    padding: 0.6rem 0.8rem;
    border-left: 3px solid #c6e94b;
    background: var(--cell);
    border-radius: 0 6px 6px 0;
    min-height: 3em;
  }
  .hint {
    margin: 0;
    font-size: 0.8rem;
    color: var(--muted);
    line-height: 1.5;
  }
  .hint b {
    color: var(--text);
  }
  code {
    background: var(--cell);
    padding: 0.05rem 0.3rem;
    border-radius: 4px;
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
    background: #c6e94b;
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
</style>
