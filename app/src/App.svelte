<script lang="ts">
  import { GrooveSession } from './lib/groove.svelte';
  import Transport from './lib/Transport.svelte';
  import StepGrid from './lib/StepGrid.svelte';
  import LessonPanel from './lib/LessonPanel.svelte';
  import ExportPanel from './lib/ExportPanel.svelte';
  import CodePanel from './lib/CodePanel.svelte';
  import SongPanel from './lib/SongPanel.svelte';
  import SynthPanel from './lib/SynthPanel.svelte';
  import AcidPanel from './lib/AcidPanel.svelte';
  import HarmonyPanel from './lib/HarmonyPanel.svelte';
  import SamplerPanel from './lib/SamplerPanel.svelte';
  import MixerPanel from './lib/MixerPanel.svelte';

  const session = new GrooveSession();

  // Keep the audio engine's track volumes in sync with mute/solo/volume.
  $effect(() => session.applyLevels());
  // Keep the Rust Drive node in sync with the Drive slider.
  $effect(() => session.applyDrive());
  // Keep the bass synth in sync with its knobs.
  $effect(() => session.applyPatch());
  // Keep the Rust acid voice in sync with the Acid Box knobs.
  $effect(() => session.applyAcid());
  // Chords and lead synths, pan and sends, reverb/delay, and the sampler.
  $effect(() => session.applyChordPatch());
  $effect(() => session.applyLeadPatch());
  $effect(() => session.applyMix());
  $effect(() => session.applyFx());
  $effect(() => session.applySample());

  function onKey(e: KeyboardEvent) {
    if (e.code === 'Space' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLSelectElement)) {
      e.preventDefault();
      // If a button has focus, Space would also "click" it, so drop the focus first.
      if (e.target instanceof HTMLButtonElement) e.target.blur();
      session.togglePlay();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<main>
  <header>
    <h1>Taal<span>Lab</span></h1>
    <p><b>Groove Anatomy</b> · <b>Live code</b> · <b>Synth Anatomy</b> · <b>Acid Box</b> · <b>Harmony</b> · <b>Sampler</b> · <b>Song mode</b>: take music apart, then build your own.</p>
  </header>

  <Transport {session} />
  <SongPanel {session} />
  <StepGrid {session} />
  <CodePanel {session} />
  <SynthPanel {session} />
  <AcidPanel {session} />
  <HarmonyPanel {session} />
  <SamplerPanel {session} />
  <MixerPanel {session} />
  <ExportPanel {session} />
  <LessonPanel {session} />
</main>

<style>
  main {
    max-width: 72rem;
    margin: 0 auto;
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  header {
    display: flex;
    align-items: baseline;
    gap: 1rem;
    flex-wrap: wrap;
  }
  h1 {
    margin: 0;
    font-size: 2rem;
    letter-spacing: -0.02em;
  }
  h1 span {
    color: var(--accent);
  }
  header p {
    margin: 0;
    color: var(--muted);
  }
</style>
