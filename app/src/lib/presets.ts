// Genre presets (written as live code) and lesson text for each layer.

import type { TrackId } from '../audio/engine';

export interface TrackInfo {
  id: TrackId;
  name: string;
  /** What the layer does in the groove. */
  role: string;
  /** How the sound is built (Web Audio parts). */
  recipe: string;
}

export const TRACKS: TrackInfo[] = [
  {
    id: 'kick',
    name: 'Kick',
    role: 'The heartbeat. In house and techno it hits every beat ("four on the floor"). Count "1-2-3-4" along with it: 4 beats make 1 bar.',
    recipe: 'A sine wave whose pitch drops fast from 150 Hz to 45 Hz while its volume fades out.',
  },
  {
    id: 'clap',
    name: 'Clap',
    role: 'Marks beats 2 and 4 (the "backbeat") and gives the groove its snap.',
    recipe: 'White noise through a band-pass filter, played as three quick bursts to sound like several hands.',
  },
  {
    id: 'hat',
    name: 'Closed hat',
    role: 'Short ticks that fill the gaps and push the groove forward. Swing affects these most, so listen to the hats when you move the swing slider.',
    recipe: 'White noise with the lows removed (high-pass filter) and a very short fade.',
  },
  {
    id: 'openhat',
    name: 'Open hat',
    role: 'The longer "tsss" between the kicks (the offbeat). It gives house its classic pumping feel.',
    recipe: 'The same filtered noise as the closed hat, with a longer fade.',
  },
  {
    id: 'bass',
    name: 'Bass',
    role: 'The low melody. It usually sits between the kicks so the two do not fight over the low end.',
    recipe: 'The bass synth (see Synth Anatomy below): an oscillator through a low-pass filter, shaped by envelopes. The default "Pluck" sound is a sawtooth whose filter closes quickly.',
  },
  {
    id: 'tabla',
    name: 'Tabla',
    role: 'A pair of Indian hand drums: the dayan (right, small, tuned) and the bayan (left, bass). Players speak rhythms as syllables called bols. Dha = both drums at once, ti/ra/ki = quick dry strokes, ge = a deep bayan boom that bends up.',
    recipe: 'Dayan: sine overtones at 1x, 2x, 3x, 4x the pitch (the black syahi spot makes them harmonic) plus a noise click. Bayan: a low sine whose pitch rises, like a palm pressing the skin.',
  },
  {
    id: 'acid',
    name: 'Acid',
    role: 'The squelchy, rubbery bassline of acid house and acid techno, from the Roland TB-303. Notes can be accented (^, louder and brighter) or slide (-, glide into the next note). Ctrl/⌘-click a cell to cycle accent and slide.',
    recipe: 'Written in Rust: a band-limited saw or square, a 4-pole ladder filter with saturating resonance feedback, a filter envelope, accent and slide. One voice, like the original.',
  },
  {
    id: 'chords',
    name: 'Chords',
    role: 'Harmony: several notes at once that set the mood (minor = dark, major = bright). Set a key and use Roman numerals (i iv v vi) so every chord fits. Pads hold for a bar; stabs hit short on the offbeat.',
    recipe: 'The same subtractive synth as the bass, one voice per note, with two detuned oscillators for width. Shaped by the Harmony panel\'s chord sound.',
  },
  {
    id: 'lead',
    name: 'Lead',
    role: 'A melody or hook above the chords. Notes from the key\'s scale always fit (the Harmony panel shows which ones).',
    recipe: 'The subtractive synth again, with a lead sound. Give it a delay send for echoes.',
  },
  {
    id: 'vox',
    name: 'Vox',
    role: 'Your own sample: a recorded voice, the Casio through the mic, or an imported file, chopped into slices s1, s2… Re-arranging vocal slices is the UK garage and house "vocal chop".',
    recipe: 'AudioBufferSourceNode plays each slice, with tiny fades so cuts don\'t click. Pitch = playback speed (like a record sped up), Reverse plays it backwards, Choke cuts the previous hit.',
  },
];

export interface Preset {
  id: string;
  name: string;
  bpm: number;
  swing: number;
  description: string;
  code: string;
  /** Bass synth sound to load with it (id from SOUND_PRESETS). */
  sound?: string;
  /** Acid Box sound to load with it (id from ACID_PRESETS). */
  acid?: string;
  /** Chord and lead sounds (ids from CHORD_SOUNDS / LEAD_SOUNDS). */
  chordSound?: string;
  leadSound?: string;
  /** Mixer sends to set (anything not listed goes back to dry and centred). */
  mix?: Partial<Record<TrackId, { pan?: number; reverb?: number; delay?: number }>>;
}

export const PRESETS: Preset[] = [
  {
    id: 'house',
    name: 'House',
    bpm: 124,
    swing: 54,
    sound: 'pluck',
    description:
      'Four-on-the-floor kick, claps on 2 and 4, open hats on every offbeat, and a bass that answers between the kicks. A touch of swing makes the 16th hats bounce.',
    code: `kick  "[x ~ ~ ~]*4"
clap  "~ x ~ x"
hat   "[~ x]*8"
oh    "[~ ~ x ~]*4"
bass  "[~ ~ a1 ~] [~ ~ a1 ~] [~ ~ c2 ~] [~ ~ g1 ~]"`,
  },
  {
    id: 'ukg',
    name: 'UK Garage (2-step)',
    bpm: 132,
    swing: 63,
    sound: 'organ',
    description:
      'No four-on-the-floor: the kick skips beats (here on 1 and just before 3), which is what "2-step" means. Heavy swing gives the shuffle. Set swing to 50 to hear how stiff it gets without it.',
    code: `kick  "[x ~ ~ ~] ~ [~ ~ x ~] ~"
clap  "~ x ~ x"
hat   "[~ ~ x x]*4"
bass  "[a1 ~ ~ a1] [~ ~ ~ c2] [~ ~ g1 ~] [~ a1 ~ ~]"`,
  },
  {
    id: 'techno',
    name: 'Techno',
    bpm: 130,
    swing: 50,
    sound: 'rumble',
    description:
      'Straight and driving: kick on every beat, closed hats on the 16ths, open hats on the offbeats, and a rolling bass that fills every gap between kicks. Hypnotic repetition matters more than melody.',
    code: `kick  "[x ~ ~ ~]*4"
clap  "~ x ~ x"
hat   "[x x ~ x]*4"
oh    "[~ ~ x ~]*4"
bass  "[~ a1 a1 a1]*4"`,
  },
  {
    id: 'minimal',
    name: 'Minimal',
    bpm: 125,
    swing: 56,
    sound: 'deep',
    description:
      'Less is more: a steady kick, one clap per bar, and a few off-grid hats and bass notes. The groove lives in small details and in space. Try moving a single hat one step to change the whole feel.',
    code: `kick  "[x ~ ~ ~]*4"
clap  "~ ~ ~ x"
hat   "[~ ~ x ~ ~ ~ ~ x]*2"
bass  "[~ ~ ~ a1] ~ [~ ~ ~ a1] [~ ~ c2 ~]"`,
  },
  {
    id: 'live',
    name: 'Live code demo',
    bpm: 128,
    swing: 52,
    description:
      'Uses the live-coding tricks: a Euclidean kick that turns out to be four-on-the-floor, random hats that change every bar, a clap that alternates each bar, a tresillo open hat and a Euclidean bassline. Edit a line and press Ctrl+Enter.',
    code: `// Euclidean, random and alternating patterns. Edit, then Ctrl+Enter.
kick  "x(4,16)"               // = four on the floor
hat   "[x?0.3 x]*8"           // ? = random drops, new every bar
clap  "~ x ~ <x [x x]>"       // < > = a different choice each bar
oh    "x(3,8,2)"              // tresillo, rotated
bass  "a1(3,8) <c2 g1>"
tabla "~ ~ ~ <~ [ti ra ki ta]>"`,
  },
  {
    id: 'song',
    name: 'Song demo',
    bpm: 124,
    swing: 54,
    sound: 'deep',
    description:
      'A whole 2-minute track in 64 bars. Each scene is a section, and the song line arranges them: intro (DJs mix in here), build (busier hats, no bass, a clap roll on its last bar), drop (everything in), break (the kick drops out, tabla takes over), drop again, outro. Every section is a multiple of 8 bars, which is phrasing.',
    code: `// A whole track. Each scene is a section; the song line arranges them.
// Shared lines (before the first scene) play in every scene unless a scene sets that track.
hat   "[~ x]*8"

scene intro
kick  "x*4"

scene build
kick  "x*4"
hat   "x*16"                              // denser hats = more energy
clap  "<[~ x ~ x]!7 x*16>"                // 7 normal bars, then a roll
// no bass in the build: holding it back makes the drop hit harder

scene drop
kick  "x*4"
clap  "~ x ~ x"
hat   "[x x ~ x]*4"
oh    "[~ ~ x ~]*4"
bass  "[~ ~ a1 ~] [~ ~ a1 ~] [~ ~ c2 ~] [~ ~ <g1 e1> ~]"

scene break
hat   "~"
bass  "a1 ~ ~ ~"
tabla "[dha ~ ti ra] [ki ta dhin ~] [dha ~ ti ra] [ki ta <tin dhin> ~]"

song "intro*8 build*8 drop*16 break*8 drop*16 intro*8"`,
  },
  {
    id: 'acid',
    name: 'Acid house',
    bpm: 124,
    swing: 54,
    acid: 'classic',
    description:
      'A 16-step acid line over a house beat. ^ marks accents, - marks slides. Turn the Acid Box cutoff and resonance while it plays: that hand on the knob IS the acid performance.',
    code: `kick  "x*4"
clap  "~ x ~ x"
hat   "[~ x]*8"
// ^ = accent, - = slide into the next note
acid  "a1 a1^ a2- c2 a1 [~ a1] g1^- a1 a1 d2^ a1- e2 ~ a1 c2^ a2-"`,
  },
  {
    id: 'acid-techno',
    name: 'Acid techno',
    bpm: 138,
    swing: 50,
    acid: 'screamer',
    sound: 'rumble',
    description:
      'Faster and harder: straight 16ths with Euclidean accents, a rolling sub bass under the acid, and the Screamer sound through heavy distortion.',
    code: `kick  "x*4"
hat   "[x x ~ x]*4"
oh    "[~ ~ x ~]*4"
bass  "[~ a1 ~ a1]*4"
acid  "[a2 a2 a3^ a2] [a2- c3 a2 a2^] [a2 a2 g2^- a2] [a2 <d3^ e3^-> a2 a3^]"`,
  },
  {
    id: 'deep-chords',
    name: 'Deep house chords',
    bpm: 122,
    swing: 56,
    sound: 'deep',
    chordSound: 'pad',
    leadSound: 'pluck-lead',
    mix: { chords: { reverb: 0.45 }, lead: { delay: 0.35, reverb: 0.2, pan: 0.2 }, hat: { pan: -0.15 }, openhat: { pan: 0.15 } },
    description:
      'Music between the beats: a key, four chords (one per bar) and a small melody, all in A minor so nothing clashes. The chords are Roman numerals: i iv VI v. Change the key in the Harmony panel and everything moves with it.',
    code: `key    "a minor"
kick   "x*4"
clap   "~ x ~ x"
hat    "[~ x]*8"
oh     "[~ ~ x ~]*4"
bass   "[~ ~ a1 ~] [~ ~ a1 ~] <[~ ~ d2 ~] [~ ~ f1 ~] [~ ~ c2 ~] [~ ~ e1 ~]>"
// one chord per bar: i iv VI v  (Am7 Dm7 Fmaj7 Em7 in A minor)
chords "<i7 iv7 vi7 v7>"
lead   "[~ e5] [~ c5] [~ ~ a4 ~] [~ <b4 a4 c5 g4>]"`,
  },
  {
    id: 'garage-stabs',
    name: 'Garage stabs',
    bpm: 132,
    swing: 64,
    sound: 'organ',
    chordSound: 'stab',
    mix: { chords: { reverb: 0.2, delay: 0.15 } },
    description:
      'UK garage harmony: short chord stabs that bounce off the 2-step kick, in F minor with minor-7th and 9th chords (the warm, jazzy sound of garage). Stabs land just before or after the beat, which is where the swing lives.',
    code: `key    "f minor"
kick   "[x ~ ~ ~] ~ [~ ~ x ~] ~"
clap   "~ x ~ x"
hat    "[~ ~ x x]*4"
bass   "[f1 ~ ~ f1] [~ ~ ~ ab1] [~ ~ eb1 ~] [~ f1 ~ ~]"
chords "[~ ~ i9 ~] [~ i9 ~ ~] [~ ~ <vi7 iv9> ~] [i9 ~ ~ ~]"`,
  },
  {
    id: 'vocal-chops',
    name: 'Vocal chops (record first)',
    bpm: 132,
    swing: 62,
    sound: 'organ',
    chordSound: 'stab',
    mix: { vox: { reverb: 0.3, delay: 0.2 }, chords: { reverb: 0.2 } },
    description:
      'A UK garage groove with a vox track playing slices of YOUR sample. Open the Sampler, record a sung phrase (or import a file), and it plays here. Different slice orders make new "words" from the same phrase.',
    code: `// Record or import a sample in the Sampler panel first.
key    "c minor"
kick   "[x ~ ~ ~] ~ [~ ~ x ~] ~"
clap   "~ x ~ x"
hat    "[~ ~ x x]*4"
bass   "[c2 ~ ~ c2] [~ ~ ~ eb2] [~ ~ g1 ~] [~ c2 ~ ~]"
chords "[~ ~ i7 ~] ~ [~ ~ <vi7 iv7> ~] ~"
vox    "[s1 ~ ~ s2] [~ s3 ~ ~] [s1 ~ s4 ~] [~ ~ <s5 s2> ~]"`,
  },
  {
    id: 'teental',
    name: 'Teental (tabla)',
    bpm: 60,
    swing: 50,
    description:
      'Teental, the most common taal in Hindustani music: 16 matras (beats) in 4 vibhags (sections) of 4. Beat 1 is sam, the strongest; beat 9 is khali ("empty"), where the bass drum drops out (tin tin ta). The fixed pattern is called the theka.',
    code: `// Teental: 16 matras in 4 vibhags. Sam = beat 1, khali = beat 9.
tabla "[dha dhin dhin dha] [dha dhin dhin dha] [dha tin tin ta] [ta dhin dhin dha]"`,
  },
  {
    id: 'tabla-techno',
    name: 'Tabla Techno',
    bpm: 124,
    swing: 54,
    description:
      'A fusion groove: a techno kick and offbeat hats under a tabla phrase. The last bol alternates each bar between tin (khali-like, no bass drum) and dhin (with bass drum).',
    code: `kick  "[x ~ ~ ~]*4"
oh    "[~ ~ x ~]*4"
bass  "[~ a1 ~ ~]*4"
tabla "[dha ~ ti ra] [ki ta dhin ~] [dha ~ ti ra] [ki ta <tin dhin> ~]"`,
  },
];

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiToName(midi: number): string {
  return `${NOTE_NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

/** Order the grid cycles through when you Shift-click (forward) or Alt-click (back) a tabla cell. */
export const BOL_CYCLE = ['dha', 'dhin', 'tin', 'ta', 'na', 'ti', 'ra', 'ki', 'ge', 'ke'];
