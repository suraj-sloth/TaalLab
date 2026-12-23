<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import Knob from './Knob.svelte';
  import { CHORD_SOUNDS, LEAD_SOUNDS, KNOBS, type SynthPatch } from '../audio/synth';
  import { NOTE_NAMES, SCALES, SCALE_INFO, inKey, keyChords, keyName, type ScaleName } from '../audio/theory';
  import { midiToName } from './presets';

  let { session }: { session: GrooveSession } = $props();

  const key = $derived(session.key);
  const chords = $derived(key ? keyChords(key) : []);
  const scaleNames = Object.keys(SCALES) as ScaleName[];

  // Two octaves of keys from C4, to show which notes are in the key (and to hear them).
  const KEYS = Array.from({ length: 25 }, (_, i) => 60 + i);
  const isBlack = (m: number) => [1, 3, 6, 8, 10].includes(m % 12);

  function setRoot(root: string) {
    if (root === '') session.setKey(null);
    else session.setKey(`${root.toLowerCase()} ${key?.scale ?? 'minor'}`);
  }
  function setScale(scale: string) {
    session.setKey(`${NOTE_NAMES[key?.root ?? 9].toLowerCase()} ${scale}`);
  }

  /** Common progressions, as Roman numerals (they work in any key). */
  const PROGRESSIONS: { name: string; code: string; minor: boolean; text: string }[] = [
    { name: 'i VI III VII', code: '<i vi iii vii>', minor: true, text: 'The big emotional minor loop (Am F C G in A minor): trance, melodic techno, pop.' },
    { name: 'i7 iv7', code: '<i7 iv7>', minor: true, text: 'A two-chord vamp: the backbone of deep house. Two chords are plenty when the groove is good.' },
    { name: 'i iv VI v', code: '<i7 iv7 vi7 v7>', minor: true, text: 'Four sevenths: warm and moving. Deep and soulful house.' },
    { name: 'i VII VI VII', code: '<i vii vi vii>', minor: true, text: 'Rocks back and forth from home: dark and hypnotic.' },
    { name: 'I V vi IV', code: '<i v vi iv>', minor: false, text: 'The most famous progression in pop (C G Am F in C major). Disco and French house love it too.' },
    { name: 'ii V I', code: '<ii7 v7 i7 i7>', minor: false, text: 'The jazz turnaround: tension (V) then release (I). Soulful and jazzy house.' },
  ];

  let infoText = $state('');
  const progressions = $derived(PROGRESSIONS.filter((p) => !key || (key.scale === 'major') === !p.minor));

  function useProgression(p: (typeof PROGRESSIONS)[number]) {
    if (session.setTrackPattern('chords', p.code)) infoText = `Chords set to "${p.code}": ${p.text}`;
  }

  /** Knobs shown for the chord and lead synths (a few of the bass synth's). */
  const CHORD_KNOBS: { id: keyof SynthPatch & keyof typeof KNOBS; label: string; format: (v: number) => string }[] = [
    { id: 'cutoff', label: 'Cutoff', format: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`) },
    { id: 'attack', label: 'Attack', format: (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`) },
    { id: 'release', label: 'Release', format: (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`) },
    { id: 'gate', label: 'Gate', format: (v) => `${Math.round(v * 100)}%` },
    { id: 'detune', label: 'Detune', format: (v) => `${v.toFixed(1)} ct` },
  ];
</script>

<section class="harmony">
  <header>
    <h3>Harmony <span>· key, chords and melody: the music between the beats</span></h3>
  </header>

  <div class="row">
    <div class="box key">
      <h4>Key</h4>
      <div class="pick">
        <select aria-label="Key root" value={key ? NOTE_NAMES[key.root] : ''} onchange={(e) => setRoot(e.currentTarget.value)}>
          <option value="">none</option>
          {#each NOTE_NAMES as n (n)}<option value={n}>{n}</option>{/each}
        </select>
        <select aria-label="Scale" disabled={!key} value={key?.scale ?? 'minor'} onchange={(e) => setScale(e.currentTarget.value)}>
          {#each scaleNames as s (s)}<option value={s}>{s}</option>{/each}
        </select>
      </div>
      {#if key}
        <p class="muted">{SCALE_INFO[key.scale]}</p>
      {:else}
        <p class="muted">
          No key set. A key picks 7 notes out of 12 that sound good together. Pick one to use chord numerals (i, iv, v)
          and to keep melodies in tune.
        </p>
      {/if}
      <div class="piano" aria-label="Notes in the key (click to hear)">
        {#each KEYS as m (m)}
          <button
            class={['k', { black: isBlack(m), in: key && inKey(m, key), root: key && m % 12 === key.root }]}
            title={midiToName(m)}
            onclick={() => session.auditionLead(m)}
            aria-label={midiToName(m)}
          ></button>
        {/each}
      </div>
      {#if key}<p class="muted small">Lit keys are in {keyName(key)}; the brightest is the root (home). Click to hear with the lead sound.</p>{/if}
    </div>

    <div class="box chords">
      <h4>Chords of the key <small>· click to hear</small></h4>
      {#if key}
        <div class="table">
          {#each chords as c (c.roman)}
            <button class="chord" onclick={() => session.auditionChord(c.roman!.replace('°', ''))}>
              <b>{c.roman}</b><span>{c.name}</span>
            </button>
          {/each}
        </div>
        <p class="muted small">
          Upper case = major (bright), lower case = minor (dark), ° = diminished (tense). In code, write the numeral in
          any case, with 7 or 9 to add notes: <code>i7</code>, <code>vi9</code>.
        </p>
        <h4>Progressions <small>· click to put on the chords track</small></h4>
        <div class="progs">
          {#each progressions as p (p.name)}
            <button onclick={() => useProgression(p)} title={p.text}>{p.name}</button>
          {/each}
        </div>
        {#if infoText}<p class="muted small">{infoText}</p>{/if}
      {:else}
        <p class="muted">Set a key to see its 7 chords. Chord names work without a key: <code>chords "&lt;am7 fmaj7 dm9 em7&gt;"</code></p>
      {/if}
    </div>
  </div>

  <div class="row">
    <div class="box">
      <h4>Chord sound</h4>
      <div class="sounds">
        {#each CHORD_SOUNDS as s (s.id)}
          <button class={{ active: session.chordSoundId === s.id }} onclick={() => session.loadChordSound(s)} title={s.description}>{s.name}</button>
        {/each}
      </div>
      <p class="muted small">{CHORD_SOUNDS.find((s) => s.id === session.chordSoundId)?.description}</p>
      <div class="knobs">
        {#each CHORD_KNOBS as k (k.id)}
          <Knob label={k.label} bind:value={session.chordPatch[k.id] as number} {...KNOBS[k.id]} format={k.format} />
        {/each}
      </div>
    </div>
    <div class="box">
      <h4>Lead sound</h4>
      <div class="sounds">
        {#each LEAD_SOUNDS as s (s.id)}
          <button class={{ active: session.leadSoundId === s.id }} onclick={() => session.loadLeadSound(s)} title={s.description}>{s.name}</button>
        {/each}
      </div>
      <p class="muted small">{LEAD_SOUNDS.find((s) => s.id === session.leadSoundId)?.description}</p>
      <div class="knobs">
        {#each CHORD_KNOBS as k (k.id)}
          <Knob label={k.label} bind:value={session.leadPatch[k.id] as number} {...KNOBS[k.id]} format={k.format} />
        {/each}
      </div>
    </div>
  </div>
</section>

<style>
  .harmony {
    background: var(--panel);
    border-radius: 10px;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
    color: #f78fb3;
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
  .row {
    display: flex;
    gap: 0.6rem;
    flex-wrap: wrap;
  }
  .box {
    flex: 1 1 20rem;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
    background: var(--cell);
    border-radius: 8px;
    padding: 0.7rem;
  }
  .muted {
    color: var(--muted);
    margin: 0;
    font-size: 0.85rem;
  }
  .small {
    font-size: 0.78rem;
  }
  .pick {
    display: flex;
    gap: 0.4rem;
  }
  .piano {
    position: relative;
    display: flex;
    height: 4.2rem;
  }
  .k {
    flex: 1;
    padding: 0;
    border-radius: 0 0 4px 4px;
    background: #d9dce3;
    border: 1px solid #555;
    min-width: 0;
  }
  .k.black {
    background: #22252d;
    height: 60%;
    flex: 0.6;
    margin: 0 -0.3%;
    z-index: 1;
  }
  .k.in {
    background: #f9c6d8;
  }
  .k.black.in {
    background: #b5537a;
  }
  .k.root {
    background: #f78fb3;
    box-shadow: inset 0 -6px 0 #fff;
  }
  .table {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 0.3rem;
  }
  .chord {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.1rem;
    padding: 0.4rem 0.1rem;
  }
  .chord b {
    color: #f78fb3;
  }
  .chord span {
    font-size: 0.75rem;
  }
  .progs,
  .sounds {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
  }
  .sounds .active {
    background: #f78fb3;
    color: #111;
  }
  .knobs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr));
    gap: 0.5rem 0.8rem;
  }
  code {
    font-size: 0.8rem;
  }
</style>
