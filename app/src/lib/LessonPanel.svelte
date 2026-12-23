<script lang="ts">
  import type { GrooveSession } from './groove.svelte';
  import { PRESETS, TRACKS } from './presets';

  let { session }: { session: GrooveSession } = $props();

  const track = $derived(TRACKS.find((t) => t.id === session.selectedTrack)!);
  const preset = $derived(PRESETS.find((p) => p.id === session.presetId));
</script>

<section class="lesson">
  <div class="card">
    <h3>Layer: {track.name}</h3>
    <p><b>What it does.</b> {track.role}</p>
    <p><b>How it's made.</b> {track.recipe}</p>
    <p class="tip">Try this: press <b>S</b> (solo) on this layer to hear it alone, then unsolo it to hear how it fits the groove.</p>
  </div>

  <div class="card">
    {#if preset}
      <h3>Genre: {preset.name} · {preset.bpm} BPM</h3>
      <p>{preset.description}</p>
    {:else}
      <h3>Your own groove</h3>
      <p>You've changed the pattern, so this is now your own groove. Load a preset to compare it with a genre.</p>
    {/if}
  </div>

  <div class="card">
    <h3>Swing</h3>
    <p>
      Swing delays every second 16th note. At 50% everything is perfectly even (straight); around 66% it becomes a
      triplet shuffle, the bounce of UK garage. Move the slider while the hats play and listen.
    </p>
  </div>

  <div class="card">
    <h3>Drive (your first Rust module)</h3>
    <p>
      Drive pushes the whole mix into a soft curve (<code>tanh</code>). Quiet parts get louder and loud peaks get
      rounded off, which adds grit and harmonics. Turn it up on Techno for an industrial edge.
    </p>
    <p class="tip">
      This is custom sound math the browser doesn't have built in, so it's written in Rust, compiled to WebAssembly and
      runs on the audio thread. Code: <code>engine/src/drive.rs</code>.
    </p>
  </div>

  <div class="card">
    <h3>Counting</h3>
    <p>
      One row is <b>1 bar</b>: 4 beats (the bold numbers), each split into 4 sixteenths. Dance tracks change something
      every <b>8, 16 or 32 bars</b>. That's phrasing, the most important idea for DJing.
    </p>
  </div>

  <div class="card">
    <h3>Live coding</h3>
    <p>
      Each line is one layer, and the text in quotes is <b>one bar</b>, split evenly among its words: <code>"x ~ x ~"</code>
      has 4 steps, <code>"x ~ ~"</code> has 3. Brackets split a step further. Live coders (TidalCycles, Strudel) play whole
      sets like this.
    </p>
    <p>
      <b>Euclidean rhythms</b> like <code>x(3,8)</code> spread hits as evenly as possible. Many traditional rhythms are
      Euclidean: (3,8) is the Cuban tresillo, (5,8) the cinquillo.
    </p>
    <p class="tip">
      Try this: change <code>hat "[~ x]*8"</code> to <code>hat "x(5,8)"</code>, press Ctrl+Enter, and listen for the
      switch on the next bar.
    </p>
  </div>

  <div class="card">
    <h3>Teental and bols</h3>
    <p>
      A <b>taal</b> is a rhythmic cycle; this lab is named after it. Teental has 16 <b>matras</b> (beats) in 4
      <b>vibhags</b> of 4, the same shape as one bar of 16ths. <b>Sam</b> (beat 1) is where everything lands;
      <b>khali</b> (beat 9) is the "empty" section, where the bass drum goes quiet: <code>dha tin tin ta</code> instead of
      <code>dha dhin dhin dha</code>.
    </p>
    <p class="tip">
      Bols are spoken syllables for strokes. Tabla players learn them by reciting before playing, so try saying the theka
      out loud with the Teental preset. The sounds here are synthesized approximations, not a real tabla.
    </p>
  </div>

  <div class="card">
    <h3>Synth basics</h3>
    <p>
      Most bass and lead sounds are made the same way: an <b>oscillator</b> makes a bright, buzzy tone, a <b>filter</b>
      carves away brightness, and <b>envelopes</b> shape how volume and brightness change over each note. It's called
      subtractive synthesis: start with too much, then take away.
    </p>
    <p class="tip">
      Try this: load Pluck, play a bassline, and slowly turn the cutoff down, then up. That sweep is in nearly every dance
      track.
    </p>
  </div>

  <div class="card">
    <h3>Acid</h3>
    <p>
      The Roland <b>TB-303</b> (1981) was sold to guitarists as a robot bass player, failed, and ended up cheap in
      second-hand shops. Chicago producers bought it, cranked the <b>resonance</b> and twisted the <b>cutoff</b> while it
      played, and acid house was born (Phuture, "Acid Tracks", 1987).
    </p>
    <p class="tip">
      Try this: load Acid house, press play, and slowly move the Acid Box cutoff from bottom to top over 16 bars. Then do
      it with resonance near the top.
    </p>
  </div>

  <div class="card">
    <h3>Arranging a track</h3>
    <p>
      A track is a loop that changes over time. Sections are multiples of <b>8 bars</b> (phrases):
      <b>intro</b> (DJs mix in here, so keep it simple), <b>build</b> (add energy: denser hats, rolls, filter opening),
      <b>drop</b> (everything in), <b>break</b> (take the kick out to breathe), then drop again and an <b>outro</b>
      for the next DJ to mix out of.
    </p>
    <p class="tip">
      Try this: load Song demo and listen for the change every 8 bars. Count "1, 2, 3, 4" per bar and bars "1 to 8" per
      phrase. DJs do this without thinking.
    </p>
  </div>

  <div class="card">
    <h3>Keys and chords</h3>
    <p>
      A <b>key</b> is a home note plus a <b>scale</b>: 7 of the 12 notes that belong together. Stack every other scale
      note and you get its <b>chords</b>, numbered in Roman numerals: in A minor, <b>i</b> = Am, <b>iv</b> = Dm,
      <b>VI</b> = F. Upper case = major (bright), lower case = minor (dark). Numerals work in any key, which is why
      producers think in them.
    </p>
    <p class="tip">
      Try this: load Deep house chords, then change the key in the Harmony panel while it plays. The song moves; it
      stays in tune with itself.
    </p>
  </div>

  <div class="card">
    <h3>Samples and vocal chops</h3>
    <p>
      A <b>sampler</b> plays back a recording. <b>Chopping</b> cuts it into slices you can re-order, so one sung phrase
      becomes new rhythms and words: the UK garage and house vocal sound. Changing the <b>pitch</b> by speed (like a
      record) also changes the length, which is part of the charm.
    </p>
    <p class="tip">
      Try this: record yourself saying "one two three four", chop at each syllable, then write
      <code>vox "s4 ~ s1 [s2 s2]"</code>.
    </p>
  </div>

  <div class="card">
    <h3>Space: pan, reverb, delay</h3>
    <p>
      A mix has width (<b>pan</b>: left to right) and depth (<b>reverb</b>: dry sounds feel close, wet ones far away).
      Tracks <b>send</b> some of their sound to one shared reverb and one delay, like on a mixing desk. Keep the kick and
      bass centred and dry; put the space on chords, hats and vocals.
    </p>
    <p class="tip">Try this: give the lead a dotted-1/8 delay send and listen to one note become a rhythm.</p>
  </div>
</section>

<style>
  .lesson {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
    gap: 1rem;
  }
  .card {
    background: var(--panel);
    border-radius: 10px;
    padding: 1rem 1.1rem;
  }
  h3 {
    margin: 0 0 0.5rem;
    font-size: 1rem;
    color: var(--accent);
  }
  p {
    margin: 0 0 0.5rem;
    line-height: 1.5;
    font-size: 0.9rem;
  }
  .tip {
    color: var(--muted);
  }
</style>
