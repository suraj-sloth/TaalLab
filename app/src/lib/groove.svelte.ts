// The TaalLab session: all the reactive state, plus transport, live code,
// song mode, the bass synth and export.
//
// The music is defined by live code. Without scenes it's one loop. With
// `scene` blocks and a `song` line it's an arranged track. The step grid is a
// view of the code for the scene in focus: clicking the grid rewrites that
// track's line, and applying code redraws the grid.

import {
  AudioEngine,
  DEFAULT_FX,
  TRACK_IDS,
  noteToMidi,
  type EngineState,
  type FxSettings,
  type MixSettings,
  type TrackId,
  type Voice,
} from '../audio/engine';
import { Scheduler, barSeconds, type BarPlan, type GrooveSource } from '../audio/scheduler';
import { loopCycles, render, warmupBarsFor } from '../audio/render';
import { encodeWav, type BitDepth } from '../audio/wav';
import {
  CHORD_SOUNDS,
  DEFAULT_CHORD_PATCH,
  DEFAULT_LEAD_PATCH,
  DEFAULT_PATCH,
  LEAD_SOUNDS,
  SOUND_PRESETS,
  type SoundPreset,
  type SynthPatch,
} from '../audio/synth';
import { NAME_CYCLE, ROMAN_CYCLE, parseChord, stepInKey, type Key } from '../audio/theory';
import {
  DEFAULT_SAMPLE_SETTINGS,
  Recorder,
  forgetSample,
  loadSavedSample,
  makeSlices,
  peakLevel,
  reverseBuffer,
  saveSample,
  sliceWord,
  trimSilence,
  type SampleSettings,
  type SamplerVoice,
} from '../audio/sampler';
import { ACID_PRESETS, DEFAULT_ACID, acidWord, splitAcidWord, type AcidParams, type AcidPreset } from '../audio/acid';
import {
  EMPTY_PROGRAM,
  cellsFor,
  compile,
  gridExact,
  setKeyLine,
  partAt,
  patternFromCells,
  scenePatterns,
  setTrackLine,
  songBars,
  type Cell,
  type CodeError,
  type Program,
} from '../live/program';
import { BOL_CYCLE, PRESETS, midiToName, type Preset } from './presets';

function perTrack<T>(make: () => T): Record<TrackId, T> {
  return Object.fromEntries(TRACK_IDS.map((id) => [id, make()])) as Record<TrackId, T>;
}

export type CellAction = 'toggle' | 'up' | 'down' | 'mark';

/** Seconds a song export (and song playback) lets the last notes ring after the final bar. */
export const SONG_TAIL_S = 2;

/** What one scheduler bar was decided to be (kept for the display and for bar()). */
interface Planned {
  /** Bar of the song (−1 = not in song mode, or the song has ended). */
  songBar: number;
  scene: string | null;
  /** Pattern cycle within the scene (drives < > and ?). */
  cycle: number;
  ended: boolean;
}

export class GrooveSession implements GrooveSource {
  bpm = $state(124);
  swing = $state(50);

  // --- Live code ---
  /** The text in the code editor (may have edits that aren't applied yet). */
  code = $state('');
  /** The code that is actually playing (or queued to play on the next bar). */
  appliedCode = $state('');
  /** The compiled code that's playing now. */
  program: Program = $state.raw(EMPTY_PROGRAM);
  /** Problems found the last time code was applied. */
  errors: CodeError[] = $state.raw([]);
  /** True while applied code waits for the next bar to start. */
  queued = $state(false);
  /** True when the editor has changes that aren't applied yet. */
  dirty = $derived(this.code !== this.appliedCode);

  // --- Position ---
  /** The scene shown in the grid (null when the code has no scenes). */
  viewScene = $state<string | null>(null);
  /** The pattern cycle shown in the grid (random and alternating patterns change per bar). */
  viewCycle = $state(0);
  /** Song bar sounding now (or where Play will start). −1 without a song. */
  songBar = $state(-1);
  /** Where Play starts in the song (click a section to move it). */
  startBar = $state(0);
  /** A scene picked while playing (scenes without a song): starts on the next bar. */
  queuedScene = $state<string | null>(null);
  /** A song bar picked while playing: jumps there on the next bar. */
  queuedJump = $state<number | null>(null);
  /** Keep repeating the current song section. */
  loopSection = $state(false);
  /** Go back to the start when the song ends (otherwise stop). */
  loopSong = $state(false);

  // --- Mixer ---
  muted = $state(perTrack(() => false));
  soloed = $state(perTrack(() => false));
  volume = $state(perTrack(() => 0.8));
  /** Master Drive amount 0..1, processed in Rust/WebAssembly. */
  drive = $state(0);
  /** Whether the Rust DSP is loaded (it loads on the first Play). */
  rustStatus = $state<'not loaded' | 'loading' | 'ready' | 'unavailable'>('not loaded');

  // --- Synth ---
  /** The bass synth's settings (the knobs). */
  patch = $state<SynthPatch>({ ...DEFAULT_PATCH });
  /** The sound preset last loaded (the knobs may have moved since). */
  soundId = $state(SOUND_PRESETS[0].id);
  /** Notes held on the keyboard right now (MIDI numbers), for lighting up keys. */
  heldNotes = $state<number[]>([]);

  // --- Acid Box ---
  /** The acid voice's knobs. */
  acid = $state<AcidParams>({ ...DEFAULT_ACID });
  acidPresetId = $state(ACID_PRESETS[0].id);
  /** Which voice the computer keyboard plays. */
  keyboardTarget = $state<'bass' | 'acid'>('bass');

  // --- Harmony ---
  chordPatch = $state<SynthPatch>({ ...DEFAULT_CHORD_PATCH });
  chordSoundId = $state(CHORD_SOUNDS[0].id);
  leadPatch = $state<SynthPatch>({ ...DEFAULT_LEAD_PATCH });
  leadSoundId = $state(LEAD_SOUNDS[0].id);
  /** The key of the code that's playing (from its key line). */
  key = $derived<Key | null>(this.program.key);

  // --- Mixer: pan and effect sends ---
  pan = $state(perTrack(() => 0));
  reverbSend = $state(perTrack(() => 0));
  delaySend = $state(perTrack(() => 0));
  fx = $state<FxSettings>({ ...DEFAULT_FX });

  // --- Sampler ---
  /** The loaded sample (raw: AudioBuffers aren't made reactive). */
  sampleBuffer: AudioBuffer | null = $state.raw(null);
  sampleName = $state('');
  sampleSettings = $state<SampleSettings>({ ...DEFAULT_SAMPLE_SETTINGS });
  /** Slice start times (seconds), recomputed when the chop settings change. */
  slices = $derived.by(() => {
    const b = this.sampleBuffer;
    const { chop, slices } = this.sampleSettings;
    return b ? makeSlices(b, { ...DEFAULT_SAMPLE_SETTINGS, chop, slices }) : [];
  });
  recording = $state(false);
  /** Shown under the sampler: what happened last (saved, too quiet, mic blocked…). */
  sampleMessage = $state('');

  // --- Transport ---
  playing = $state(false);
  paused = $state(false);
  currentStep = $state(-1);
  presetId = $state('');
  selectedTrack = $state<TrackId>('kick');

  private pending: Program | null = null;
  private lastBassNote = 'a1';
  private lastAcidNote = 'a1';
  private lastLeadNote = 'a4';
  private lastChord = '';
  private lastSlice = 's1';
  private reversed: AudioBuffer | null = null;
  private recorder: Recorder | null = null;
  private engine: AudioEngine | null = null;
  private liveCtx: AudioContext | null = null;
  private enginePromise: Promise<AudioEngine> | null = null;
  private starting = false;
  private scheduler: Scheduler | null = null;
  private stepQueue: { step: number; time: number; cycle: number }[] = [];
  private raf = 0;
  /** Scheduler bar number → what it plays. */
  private plans = new Map<number, Planned>();
  /** Scenes mode: the scene playing now. */
  private playScene: string | null = null;
  /** Loops: pattern cycle the scheduler's bar 0 maps to (lets Pause resume mid-loop). */
  private loopOffset = 0;
  /** Song mode: where the scheduler's bar 0 starts in the song. */
  private firstBar = 0;
  /** Audio time when a finished song has rung out, then playback stops. */
  private endAt: number | null = null;
  private held = new Map<number, Voice>();
  private wanted = new Set<number>();

  constructor() {
    this.loadPreset(PRESETS[0]);
    if (typeof indexedDB !== 'undefined') void this.restoreSample();
  }

  get hasSong(): boolean {
    return this.program.song !== null;
  }

  // --- Live code ------------------------------------------------------------

  /**
   * Compile the editor's code. With errors, nothing changes and the old
   * music keeps playing. While playing, the new code starts on the next bar,
   * so the change lands in time, like a DJ dropping in a new loop.
   */
  applyCode(): boolean {
    const { program, errors } = compile(this.code);
    this.errors = errors;
    if (errors.length) return false;
    this.appliedCode = this.code;
    if (this.presetId && PRESETS.find((p) => p.id === this.presetId)?.code !== this.code) this.presetId = '';
    if (this.playing) {
      this.pending = program;
      this.queued = true;
    } else {
      this.program = program;
      this.resetPosition();
    }
    return true;
  }

  loadPreset(p: Preset): void {
    if (this.playing || this.paused) this.stop();
    this.presetId = p.id;
    this.bpm = p.bpm;
    this.swing = p.swing;
    this.code = p.code;
    this.startBar = 0;
    this.applyCode();
    if (p.sound) {
      const sound = SOUND_PRESETS.find((s) => s.id === p.sound);
      if (sound) this.loadSound(sound);
    }
    if (p.acid) {
      const acid = ACID_PRESETS.find((a) => a.id === p.acid);
      if (acid) this.loadAcid(acid);
    }
    const chordSound = CHORD_SOUNDS.find((c) => c.id === p.chordSound);
    if (chordSound) this.loadChordSound(chordSound);
    const leadSound = LEAD_SOUNDS.find((c) => c.id === p.leadSound);
    if (leadSound) this.loadLeadSound(leadSound);
    // Each preset brings its own mix (dry and centred unless it says otherwise).
    for (const id of TRACK_IDS) {
      this.pan[id] = p.mix?.[id]?.pan ?? 0;
      this.reverbSend[id] = p.mix?.[id]?.reverb ?? 0;
      this.delaySend[id] = p.mix?.[id]?.delay ?? 0;
    }
  }

  clear(): void {
    this.presetId = '';
    this.code = '// Empty. Click the grid or type a pattern, e.g.  kick "x(3,8)"\n';
    this.applyCode();
  }

  // --- Scheduler interface (GrooveSource) --------------------------------------

  /** Decide what scheduler bar `cycle` plays. Called just before it's booked. */
  onCycle(cycle: number, time: number): void {
    if (this.pending) {
      this.program = this.pending;
      this.pending = null;
      this.queued = false;
    }
    const prog = this.program;
    let plan: Planned;

    if (prog.song) {
      const total = songBars(prog);
      const prev = this.plans.get(cycle - 1);
      let pos: number;
      if (cycle === 0) pos = this.firstBar < total ? this.firstBar : 0;
      else if (!prev || prev.ended) pos = -1;
      else if (this.queuedJump !== null) {
        pos = Math.min(this.queuedJump, total - 1);
        this.queuedJump = null;
      } else {
        pos = prev.songBar + 1;
        const part = partAt(prog, prev.songBar);
        if (this.loopSection && part && pos >= part.start + part.bars) pos = part.start;
        if (pos >= total) pos = this.loopSong ? 0 : -1;
      }
      const part = pos >= 0 ? partAt(prog, pos) : undefined;
      if (part) plan = { songBar: pos, scene: part.scene, cycle: pos - part.start, ended: false };
      else {
        plan = { songBar: -1, scene: null, cycle: 0, ended: true };
        this.endAt ??= time + SONG_TAIL_S;
      }
    } else {
      if (this.queuedScene !== null) {
        this.playScene = this.queuedScene;
        this.queuedScene = null;
      }
      const scene = prog.sceneNames.length ? (prog.sceneNames.includes(this.playScene ?? '') ? this.playScene : prog.sceneNames[0]) : null;
      plan = { songBar: -1, scene, cycle: cycle + this.loopOffset, ended: false };
    }

    this.plans.set(cycle, plan);
    this.plans.delete(cycle - 32);
  }

  /** What scheduler bar `cycle` plays (decided in onCycle). */
  bar(cycle: number): BarPlan | null {
    const plan = this.plans.get(cycle);
    if (!plan || plan.ended) return null;
    return { patterns: scenePatterns(this.program, plan.scene), cycle: plan.cycle, key: this.program.key };
  }

  // --- Song and scene navigation ---------------------------------------------

  /** Scenes without a song: show this scene (and play it, from the next bar if playing). */
  selectScene(scene: string): void {
    if (this.playing && !this.hasSong) this.queuedScene = scene;
    else {
      this.viewScene = scene;
      this.viewCycle = 0;
      this.playScene = scene;
    }
  }

  /** Song: start from this bar (or jump there on the next bar if playing). */
  jumpTo(bar: number): void {
    if (!this.hasSong) return;
    if (this.playing) {
      this.queuedJump = bar;
      return;
    }
    this.paused = false;
    this.startBar = bar;
    this.resetPosition();
  }

  /** Point the view at the start position (after Stop, a new program or a jump). */
  private resetPosition(): void {
    const prog = this.program;
    this.viewCycle = 0;
    this.loopOffset = 0;
    if (prog.song) {
      if (this.startBar >= songBars(prog)) this.startBar = 0;
      const part = partAt(prog, this.startBar)!;
      this.songBar = this.startBar;
      this.viewScene = part.scene;
      this.viewCycle = this.startBar - part.start;
    } else {
      this.songBar = -1;
      if (!prog.sceneNames.length) this.viewScene = null;
      else if (!this.viewScene || !prog.sceneNames.includes(this.viewScene)) this.viewScene = prog.sceneNames[0];
      this.playScene = this.viewScene;
    }
  }

  // --- Grid view of the code ------------------------------------------------

  /** What a track plays in the bar in view, folded onto the 16 cells. */
  cells(track: TrackId): Cell[] {
    return cellsFor(scenePatterns(this.program, this.viewScene)[track], this.viewCycle);
  }

  /** False when the track uses code-only features (randomness, alternation, finer timing). */
  isGridExact(track: TrackId): boolean {
    return gridExact(scenePatterns(this.program, this.viewScene)[track]);
  }

  /**
   * Edit one cell. Toggle a hit, or Shift/Alt to change the note or bol. The
   * track's code line is rewritten to match (inside the scene in view, if the
   * code has scenes), so grid and code stay in sync. Grid edits apply at once.
   */
  editCell(track: TrackId, step: number, action: CellAction): void {
    const values = this.cells(track).map((c) => (c.on ? c.value : null));
    const current = values[step];
    if (action === 'toggle') {
      values[step] = current ? null : this.defaultValue(track);
    } else if (action === 'mark') {
      // Acid: cycle plain → accent → slide → accent + slide.
      if (!current || track !== 'acid') return;
      const w = splitAcidWord(current);
      const k = ((w.accent ? 1 : 0) + (w.slide ? 2 : 0) + 1) % 4;
      values[step] = acidWord(w.base, (k & 1) !== 0, (k & 2) !== 0);
    } else {
      if (!current) return;
      const next = shiftValue(track, current, action === 'up' ? 1 : -1, this.program.key, this.slices.length);
      if (next === current) return;
      values[step] = next;
    }
    if (track === 'bass' && values[step]) this.lastBassNote = values[step]!;
    if (track === 'acid' && values[step]) this.lastAcidNote = splitAcidWord(values[step]!).base;
    if (track === 'lead' && values[step]) this.lastLeadNote = values[step]!;
    if (track === 'chords' && values[step]) this.lastChord = values[step]!;
    if (track === 'vox' && values[step]) this.lastSlice = values[step]!;

    const text = patternFromCells(values);
    const scene = this.program.sceneNames.length ? this.viewScene : null;
    const applied = setTrackLine(this.appliedCode, track, text, scene);
    const { program, errors } = compile(applied);
    if (errors.length) return; // can't happen: the grid only writes valid words
    this.program = program;
    this.pending = null;
    this.queued = false;
    this.appliedCode = applied;
    this.code = setTrackLine(this.code, track, text, scene);
    this.presetId = '';
  }

  /**
   * Replace a track's whole pattern (e.g. a chord progression picked in the
   * Harmony panel), in the scene in view. Applies at once if it compiles.
   */
  setTrackPattern(track: TrackId, text: string): boolean {
    const scene = this.program.sceneNames.length ? this.viewScene : null;
    const applied = setTrackLine(this.appliedCode, track, text, scene);
    const { program, errors } = compile(applied);
    if (errors.length) return false;
    if (this.playing) {
      this.pending = program;
      this.queued = true;
    } else {
      this.program = program;
      this.pending = null;
      this.queued = false;
    }
    this.appliedCode = applied;
    this.code = setTrackLine(this.code, track, text, scene);
    this.presetId = '';
    return true;
  }

  private defaultValue(track: TrackId): string {
    if (track === 'bass') return this.lastBassNote;
    if (track === 'acid') return this.lastAcidNote;
    if (track === 'tabla') return 'dha';
    if (track === 'lead') return this.lastLeadNote;
    if (track === 'vox') return this.lastSlice;
    if (track === 'chords') {
      // Keep using what was last placed, if it still fits (numerals need a key).
      if (this.lastChord && parseChord(this.lastChord, this.program.key)) return this.lastChord;
      return this.program.key ? 'i' : 'am';
    }
    return 'x';
  }

  // --- Mixer ------------------------------------------------------------------

  isAudible(id: TrackId): boolean {
    const anySolo = TRACK_IDS.some((t) => this.soloed[t]);
    return !this.muted[id] && (!anySolo || this.soloed[id]);
  }

  private levels(): Record<TrackId, number> {
    return Object.fromEntries(TRACK_IDS.map((id) => [id, this.isAudible(id) ? this.volume[id] : 0])) as Record<TrackId, number>;
  }

  /** Push mute/solo/volume to the audio engine. Reads state first so $effect tracks it. */
  applyLevels(): void {
    const levels = this.levels();
    if (!this.engine) return;
    for (const id of TRACK_IDS) this.engine.setTrackLevel(id, levels[id]);
  }

  /** Push pan and sends to the engine. Reads state first so $effect tracks it. */
  applyMix(): void {
    const mix = this.mixSnapshot();
    if (!this.engine) return;
    for (const id of TRACK_IDS) this.engine.setTrackMix(id, mix.pan[id], mix.reverb[id], mix.delay[id]);
  }

  /** Push reverb size and delay settings (the delay follows the tempo). */
  applyFx(): void {
    const fx = $state.snapshot(this.fx);
    const bpm = this.bpm;
    this.engine?.setFx(fx, bpm);
  }

  private mixSnapshot(): MixSettings {
    return { pan: $state.snapshot(this.pan), reverb: $state.snapshot(this.reverbSend), delay: $state.snapshot(this.delaySend) };
  }

  /** Push the Drive amount to the Rust node. Reads state first so $effect tracks it. */
  applyDrive(): void {
    const amount = this.drive;
    this.engine?.setDrive(amount);
  }

  // --- Synth --------------------------------------------------------------------

  loadSound(s: SoundPreset): void {
    this.patch = { ...s.patch };
    this.soundId = s.id;
  }

  /** Push the synth knobs to the engine. Reads state first so $effect tracks it. */
  applyPatch(): void {
    const patch = $state.snapshot(this.patch);
    this.engine?.setPatch(patch);
  }

  loadAcid(a: AcidPreset): void {
    this.acid = { ...a.params };
    this.acidPresetId = a.id;
  }

  /** Push the Acid Box knobs to the Rust voice. Reads state first so $effect tracks it. */
  applyAcid(): void {
    const params = $state.snapshot(this.acid);
    this.engine?.setAcid(params);
  }

  loadChordSound(s: SoundPreset): void {
    this.chordPatch = { ...s.patch };
    this.chordSoundId = s.id;
  }

  loadLeadSound(s: SoundPreset): void {
    this.leadPatch = { ...s.patch };
    this.leadSoundId = s.id;
  }

  applyChordPatch(): void {
    const patch = $state.snapshot(this.chordPatch);
    this.engine?.setChordPatch(patch);
  }

  applyLeadPatch(): void {
    const patch = $state.snapshot(this.leadPatch);
    this.engine?.setLeadPatch(patch);
  }

  /** Change the key: rewrites (or adds) the key line in the code and applies it. null removes it. */
  setKey(key: string | null): void {
    this.code = setKeyLine(this.code, key);
    this.applyCode();
  }

  /** Hear a chord (word like "i", "vi7", "fmaj7") with the chord sound, through the chords track's effects. */
  async auditionChord(word: string): Promise<void> {
    const c = parseChord(word, this.program.key);
    if (!c) return;
    const engine = await this.ensureEngine();
    engine.chord(engine.ctx.currentTime + 0.02, c.notes, 1.2, $state.snapshot(this.chordPatch), engine.previewOut('chords'));
  }

  /** Hear one lead note. */
  async auditionLead(midi: number): Promise<void> {
    const engine = await this.ensureEngine();
    engine.lead(engine.ctx.currentTime + 0.02, midi, 0.4, $state.snapshot(this.leadPatch), engine.previewOut('lead'));
  }

  // --- Sampler --------------------------------------------------------------------

  /** The sample as the engine needs it (null = none). */
  private samplerVoice(): SamplerVoice | null {
    const buffer = this.sampleBuffer;
    const settings = $state.snapshot(this.sampleSettings);
    const slices = this.slices;
    if (!buffer) return null;
    if (!this.reversed || this.reversed.length !== buffer.length) this.reversed = reverseBuffer(buffer);
    return { buffer, reversed: this.reversed, slices, settings };
  }

  /** Push the sample and its knobs to the engine. Reads state first so $effect tracks it. */
  applySample(): void {
    const v = this.samplerVoice();
    this.engine?.setSample(v);
  }

  /** Hear one slice (s1 = 0), or the whole sample with 'all'. */
  async auditionSlice(which: number | 'all'): Promise<void> {
    const v = this.samplerVoice();
    if (!v) return;
    const engine = await this.ensureEngine();
    engine.sample(engine.ctx.currentTime + 0.02, which === 'all' ? 'x' : `s${which + 1}`, engine.previewOut('vox'), v);
  }

  /** Use a decoded recording or file as the sample, and keep it for next time. */
  private async useSample(buffer: AudioBuffer, name: string): Promise<void> {
    const trimmed = trimSilence(buffer);
    const peak = peakLevel(trimmed);
    this.reversed = null;
    this.sampleBuffer = trimmed;
    this.sampleName = name;
    // Quiet recordings: raise the gain so the peak is near full level (max 4x).
    this.sampleSettings.gain = peak > 0 ? Math.min(2, Number((0.9 / peak).toFixed(2))) : 1;
    this.sampleMessage =
      peak < 0.05
        ? 'Very quiet: move closer to the mic or sing louder. The Gain knob was turned up.'
        : `Loaded ${trimmed.duration.toFixed(1)} s. It's saved in this browser, so it'll be here after a reload.`;
    try {
      await saveSample(name, trimmed, $state.snapshot(this.sampleSettings));
    } catch {
      this.sampleMessage = `Loaded ${trimmed.duration.toFixed(1)} s (couldn't save it in this browser, so it'll be gone after a reload).`;
    }
  }

  /** Import an audio file (WAV, MP3, M4A, OGG…). */
  async importFile(file: File): Promise<void> {
    try {
      const ctx = new OfflineAudioContext(1, 1, 44100);
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
      if (buffer.duration > 60) {
        this.sampleMessage = 'That file is over 60 seconds. Cut it to the phrase you want first: samplers work best with short sounds.';
        return;
      }
      await this.useSample(buffer, file.name.replace(/\.[^.]+$/, ''));
    } catch {
      this.sampleMessage = `Couldn't read "${file.name}" as audio. Try a WAV or MP3.`;
    }
  }

  /** Start recording from the microphone. */
  async startRecording(): Promise<void> {
    if (this.recording) return;
    const engine = await this.ensureEngine();
    this.recorder = new Recorder();
    try {
      await this.recorder.start(engine.ctx as AudioContext);
      this.recording = true;
      this.sampleMessage = 'Recording… sing or play, then press Stop.';
    } catch {
      this.recorder = null;
      this.sampleMessage = 'No microphone access. Allow the mic for this site in the browser (the icon in the address bar) and try again.';
    }
  }

  /** Stop recording and load what was recorded. */
  async stopRecording(): Promise<void> {
    if (!this.recording || !this.recorder || !this.engine) return;
    this.recording = false;
    try {
      const buffer = await this.recorder.stop(this.engine.ctx);
      if (buffer.duration < 0.1) this.sampleMessage = 'That recording was empty. Try again.';
      else await this.useSample(buffer, `recording ${new Date().toLocaleTimeString()}`);
    } catch {
      this.sampleMessage = "Couldn't decode the recording. Try again, or import a file instead.";
    } finally {
      this.recorder = null;
    }
  }

  /** The mic level 0..1 while recording (for the meter). */
  micLevel(): number {
    return this.recorder?.level() ?? 0;
  }

  /** Forget the sample (and its saved copy). */
  async clearSample(): Promise<void> {
    this.sampleBuffer = null;
    this.sampleName = '';
    this.reversed = null;
    this.sampleMessage = '';
    await forgetSample().catch(() => {});
  }

  /** Save the chop settings with the sample. */
  async saveSampleSettings(): Promise<void> {
    if (!this.sampleBuffer) return;
    await saveSample(this.sampleName, this.sampleBuffer, $state.snapshot(this.sampleSettings)).catch(() => {});
  }

  private async restoreSample(): Promise<void> {
    try {
      const saved = await loadSavedSample();
      if (!saved || this.sampleBuffer) return;
      this.sampleBuffer = saved.buffer;
      this.sampleName = saved.name;
      this.sampleSettings = saved.settings;
    } catch {
      // No saved sample, or storage is blocked: start without one.
    }
  }

  /** The acid track's analyser (for the Acid Box scope), once audio has started. */
  acidAnalyser(): AnalyserNode | null {
    return this.engine?.acidAnalyser ?? null;
  }

  /** null until audio starts; then whether the Rust acid voice loaded. */
  acidReady(): boolean | null {
    return this.engine ? this.engine.acidReady : null;
  }

  /**
   * Play a phrase on the acid voice (the accent/slide ear challenge).
   * Steps are 16ths at the current tempo. Returns the length in seconds.
   */
  async playAcidPhrase(words: string[]): Promise<number> {
    const engine = await this.ensureEngine();
    const step = barSeconds(this.bpm) / 16;
    const t0 = engine.ctx.currentTime + 0.05;
    words.forEach((w, i) => {
      const n = splitAcidWord(w);
      const midi = noteToMidi(n.base) ?? 33;
      engine.acidNote(t0 + i * step, t0 + (i + 1) * step, midi, n.accent, n.slide);
    });
    return words.length * step + 0.2;
  }

  /** The engine's bass analyser (for the scope and spectrum), once audio has started. */
  analyser(): AnalyserNode | null {
    return this.engine?.bassAnalyser ?? null;
  }

  /** Press a key: the note holds until noteOff. Call it straight from the key/pointer event. */
  async noteOn(midi: number, accent = false): Promise<void> {
    if (this.wanted.has(midi)) return;
    this.wanted.add(midi);
    this.heldNotes = [...this.wanted];
    const engine = await this.ensureEngine();
    if (this.keyboardTarget === 'acid') {
      if (this.wanted.has(midi)) engine.acidKeyDown(midi, accent);
      return;
    }
    if (!this.wanted.has(midi) || this.held.has(midi)) {
      // Released before audio was ready: play a short blip so the tap still sounds.
      if (!this.held.has(midi)) engine.bass(engine.ctx.currentTime + 0.01, midi, 0.2, this.patch, engine.previewBus);
      return;
    }
    this.held.set(midi, engine.noteOn(engine.ctx.currentTime + 0.005, midi, $state.snapshot(this.patch), engine.previewBus));
  }

  noteOff(midi: number): void {
    this.wanted.delete(midi);
    this.heldNotes = [...this.wanted];
    this.engine?.acidKeyUp(midi);
    const v = this.held.get(midi);
    if (!v || !this.engine) return;
    this.held.delete(midi);
    this.engine.noteOff(v, this.engine.ctx.currentTime);
  }

  allNotesOff(): void {
    for (const midi of [...this.wanted]) this.noteOff(midi);
  }

  /** Play a short phrase with a given patch (ear challenge). Returns its length in seconds. */
  async playPhrase(patch: SynthPatch, notes = [33, 33, 45, 36, 33, 31, 33, 36]): Promise<number> {
    const engine = await this.ensureEngine();
    const step = 0.24;
    const t0 = engine.ctx.currentTime + 0.05;
    notes.forEach((midi, i) => engine.bass(t0 + i * step, midi, step, patch, engine.previewBus));
    return notes.length * step + patch.release;
  }

  // --- Export -------------------------------------------------------------------

  /**
   * Render to a WAV file.
   *   'song': the whole arrangement from silence, plus a tail so the end rings out.
   *   n bars: a seamless loop of the scene in view.
   */
  async exportWav(length: number | 'song', bitDepth: BitDepth): Promise<Blob> {
    const prog = this.pending ?? this.program; // the newest applied code
    const bpm = this.bpm;
    const swing = this.swing;
    const state = this.engineState();

    let audio: AudioBuffer;
    if (length === 'song') {
      const total = songBars(prog);
      if (!total) throw new Error('this code has no song line');
      const source: GrooveSource = {
        bpm,
        swing,
        bar: (i) => {
          const part = partAt(prog, i);
          return part ? { patterns: scenePatterns(prog, part.scene), cycle: i - part.start, key: prog.key } : null;
        },
      };
      const cycles = Array.from({ length: total }, (_, i) => i);
      // Long reverbs and echoes need longer to fade out at the end.
      const tail = Math.max(SONG_TAIL_S, Math.min(8, fxTailSeconds(state) + 0.5));
      audio = await render(source, { cycles, warmupBars: 0, tailSeconds: tail, state });
    } else {
      const patterns = scenePatterns(prog, this.viewScene);
      const source: GrooveSource = { bpm, swing, bar: (cycle) => ({ patterns, cycle, key: prog.key }) };
      // Warm up long enough that the loop's reverb and echoes are already ringing at the start.
      const warmup = warmupBarsFor(fxTailSeconds(state), bpm);
      audio = await render(source, { cycles: loopCycles(length, warmup), warmupBars: warmup, tailSeconds: 0, state });
    }
    return new Blob([encodeWav(audio, bitDepth)], { type: 'audio/wav' });
  }

  /** Every sound setting, as a plain snapshot (for renders). */
  private engineState(): EngineState {
    return {
      bpm: this.bpm,
      levels: this.levels(),
      drive: this.drive,
      patch: $state.snapshot(this.patch),
      chordPatch: $state.snapshot(this.chordPatch),
      leadPatch: $state.snapshot(this.leadPatch),
      acid: $state.snapshot(this.acid),
      mix: this.mixSnapshot(),
      fx: $state.snapshot(this.fx),
      sample: this.samplerVoice(),
    };
  }

  /** A descriptive file name, e.g. taallab-ukg-132bpm-4bars.wav or taallab-song-demo-124bpm-song.wav */
  exportName(length: number | 'song'): string {
    const base = `taallab-${this.presetId || 'groove'}-${this.bpm}bpm`;
    if (length === 'song') return `${base}-song.wav`;
    const scene = this.viewScene ? `-${this.viewScene}` : '';
    return `${base}${scene}-${length}bar${length > 1 ? 's' : ''}.wav`;
  }

  /** Song length as m:ss (with the tail). */
  songDuration(): string {
    const total = songBars(this.program);
    return formatTime(total * barSeconds(this.bpm));
  }

  // --- Transport ----------------------------------------------------------------

  /**
   * Create the audio engine on first use. Browsers only allow audio after a user
   * gesture, so the AudioContext is created synchronously, inside the
   * click/keypress, before any await.
   */
  private ensureEngine(): Promise<AudioEngine> {
    if (!this.enginePromise) {
      this.liveCtx = new AudioContext({ latencyHint: 'interactive' });
      this.rustStatus = 'loading';
      this.enginePromise = AudioEngine.create(this.liveCtx).then((engine) => {
        this.engine = engine;
        this.rustStatus = engine.rustReady ? 'ready' : 'unavailable';
        this.scheduler = new Scheduler(engine, this, (step, time, cycle) => this.stepQueue.push({ step, time, cycle }));
        this.applyLevels();
        this.applyDrive();
        this.applyPatch();
        this.applyAcid();
        this.applyChordPatch();
        this.applyLeadPatch();
        this.applyMix();
        this.applyFx();
        this.applySample();
        return engine;
      });
    }
    void this.liveCtx!.resume();
    return this.enginePromise;
  }

  async play(): Promise<void> {
    if (this.playing || this.starting) return;
    this.starting = true;
    try {
      const enginePromise = this.ensureEngine();
      await enginePromise;
      await this.liveCtx!.resume();
      // Resume after Pause from the bar in view; otherwise from the start position.
      if (this.hasSong) this.firstBar = this.paused ? Math.max(0, this.songBar) : this.startBar;
      else this.loopOffset = this.paused ? this.viewCycle : 0;
      this.playScene = this.viewScene;
      this.plans.clear();
      this.endAt = null;
      this.paused = false;
      this.scheduler!.start();
      this.playing = true;
      this.raf = requestAnimationFrame(this.draw);
    } finally {
      this.starting = false;
    }
  }

  /** Stop and remember where: Play resumes from the start of the bar that was sounding. */
  pause(): void {
    if (!this.playing) return;
    this.halt();
    this.paused = true;
  }

  /** Stop and go back to the start position. */
  stop(): void {
    this.halt();
    this.paused = false;
    this.resetPosition();
  }

  private halt(): void {
    this.scheduler?.stop();
    this.engine?.acidAllOff();
    cancelAnimationFrame(this.raf);
    this.stepQueue = [];
    this.plans.clear();
    this.playing = false;
    this.currentStep = -1;
    this.endAt = null;
    this.queuedJump = null;
    if (this.queuedScene !== null) {
      this.viewScene = this.queuedScene;
      this.queuedScene = null;
    }
    if (this.pending) {
      this.program = this.pending;
      this.pending = null;
      this.queued = false;
    }
  }

  /** Space bar: play / pause. */
  togglePlay(): void {
    if (this.playing) this.pause();
    else void this.play();
  }

  /** Light up the step that is actually sounding now (audio is scheduled ~100 ms ahead). */
  private draw = (): void => {
    const now = this.engine!.ctx.currentTime;
    while (this.stepQueue.length && this.stepQueue[0].time <= now) {
      const s = this.stepQueue.shift()!;
      this.currentStep = s.step;
      const plan = this.plans.get(s.cycle);
      if (plan && !plan.ended) {
        if (plan.scene !== this.viewScene) this.viewScene = plan.scene;
        if (plan.cycle !== this.viewCycle) this.viewCycle = plan.cycle;
        if (plan.songBar !== this.songBar) this.songBar = plan.songBar;
      }
    }
    if (this.endAt !== null && now >= this.endAt) {
      this.stop(); // the song has ended and rung out
      return;
    }
    if (this.endAt !== null && !this.stepQueue.length) this.currentStep = -1;
    this.raf = requestAnimationFrame(this.draw);
  };
}

/** Seconds of reverb/delay tail with these settings (0 when no track sends to them). */
function fxTailSeconds(s: EngineState): number {
  const anyReverb = TRACK_IDS.some((id) => s.mix.reverb[id] > 0 && s.levels[id] > 0);
  const anyDelay = TRACK_IDS.some((id) => s.mix.delay[id] > 0 && s.levels[id] > 0);
  const delayTime = (60 / s.bpm) * s.fx.delayBeats;
  const repeats = s.fx.delayFeedback > 0.01 ? Math.log(0.001) / Math.log(s.fx.delayFeedback) : 1;
  return Math.max(anyReverb ? s.fx.reverbSize : 0, anyDelay ? delayTime * 2 * repeats : 0);
}

/**
 * Shift/Alt-click: bass notes move by a semitone, lead notes along the key's
 * scale, chords through the key's numerals, tabla through the bols, vox through the slices.
 */
function shiftValue(track: TrackId, value: string, dir: 1 | -1, key: Key | null, sliceCount: number): string {
  if (track === 'lead') {
    const m = noteToMidi(value) ?? 69;
    const next = key ? stepInKey(m, dir, key) : m + dir;
    return midiToName(Math.min(96, Math.max(48, next))).toLowerCase();
  }
  if (track === 'chords') {
    const cycle = key ? ROMAN_CYCLE : NAME_CYCLE;
    const i = cycle.indexOf(value.toLowerCase());
    return cycle[(Math.max(0, i) + dir + cycle.length) % cycle.length];
  }
  if (track === 'vox') {
    const n = Math.max(1, sliceCount);
    const w = sliceWord(value);
    const k = w === 'all' || w === null ? -1 : w % n;
    // x (whole sample) sits before s1.
    const next = (((k + 1 + dir) % (n + 1)) + n + 1) % (n + 1);
    return next === 0 ? 'x' : `s${next}`;
  }
  if (track === 'bass') {
    const midi = Math.min(52, Math.max(24, (noteToMidi(value) ?? 33) + dir));
    return midiToName(midi).toLowerCase();
  }
  if (track === 'acid') {
    const w = splitAcidWord(value);
    const midi = Math.min(60, Math.max(24, (noteToMidi(w.base) ?? 33) + dir));
    return acidWord(midiToName(midi).toLowerCase(), w.accent, w.slide);
  }
  if (track === 'tabla') {
    const i = BOL_CYCLE.indexOf(value);
    return BOL_CYCLE[(Math.max(0, i) + dir + BOL_CYCLE.length) % BOL_CYCLE.length];
  }
  return value;
}

export function formatTime(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
