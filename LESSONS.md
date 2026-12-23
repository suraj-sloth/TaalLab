# TaalLab lessons

Everything the lab teaches, in one place, from zero. Each section matches a part of the app, so you can read a
section and then try it there. Your own progress notes live in `LEARNING.md`.

**Contents:**

1. [Rhythm basics](#1-rhythm-basics)
2. [The drum layers](#2-the-drum-layers)
3. [Swing](#3-swing)
4. [Live coding](#4-live-coding)
5. [Euclidean rhythms](#5-euclidean-rhythms)
6. [Tabla and Teental](#6-tabla-and-teental)
7. [Synth anatomy](#7-synth-anatomy)
8. [Acid (the TB-303)](#8-acid-the-tb-303)
9. [Drive (distortion)](#9-drive-distortion)
10. [Arranging a track (song mode)](#10-arranging-a-track-song-mode)
11. [Keys, chords and melody](#11-keys-chords-and-melody)
12. [Sampling and vocal chops](#12-sampling-and-vocal-chops)
13. [Space: pan, reverb and delay](#13-space-pan-reverb-and-delay)
14. [Exporting](#14-exporting)
15. [Glossary](#15-glossary)

---

## 1. Rhythm basics

- **Beat**: the pulse you nod your head to. In house and techno, the kick drum plays every beat.
- **BPM** (beats per minute): the tempo. House is about 120–126, techno 125–140, UK garage about 130–135.
- **Bar**: a group of **4 beats**. Count "**1** 2 3 4, **2** 2 3 4, …".
- **16th notes (steps)**: each beat split into 4 sixteenths, so one bar is 16 steps. That's one row of the grid.
  The bold numbers 1–4 above the grid are the beats.
- **Phrase**: 8, 16 or 32 bars. Dance music changes something at the start of every phrase: a new layer, a drop, a
  break. Hearing phrases is *the* core DJ skill, because you start the next track on a phrase boundary.

> Try: play House and count bars out loud. Listen for anything that changes every 8 bars. In the Song demo
> preset, the timeline draws a thin line every 8 bars.

## 2. The drum layers

| Layer | Job | How it's made in the lab |
|---|---|---|
| **Kick** | The heartbeat, every beat ("four on the floor") | A sine wave whose pitch drops fast (150 Hz → 45 Hz) |
| **Clap** | Snap on beats 2 and 4 (the "backbeat") | Filtered noise in three quick bursts, like several hands |
| **Closed hat** | Short ticks that push the groove forward | Noise with the lows removed, very short |
| **Open hat** | The "tsss" on the offbeat (between kicks), which gives house its pump | Same noise, longer fade |
| **Bass** | The low melody, usually *between* the kicks | The bass synth (section 7) |
| **Tabla** | Indian hand drums, played as spoken syllables (section 6) | Pitched sine overtones + noise clicks |

**Offbeat** means halfway between two beats ("1 **and** 2 **and**"). The open hat on the offbeat is the most
recognizable house sound.

> Try: solo (**S**) one layer at a time, then unsolo it and hear how it fits.

## 3. Swing

Swing **delays every second 16th note**. Think of 16ths in pairs: the first note of a pair stays on time, and the
second is pushed later.

- **50%**: straight. The second note lands exactly halfway through the pair, which is mechanical and even.
- **~54–58%**: a light bounce (a lot of house).
- **~66%**: a triplet shuffle: the second note lands two-thirds of the way through. This is the UK garage bounce.
- **75%**: very heavy, almost "dotted".

```
straight (50%):  x . x . x . x .     each pair split 50/50
swung    (66%):  x . . x x . . x     second note pushed later
```

Swing mostly affects the **hats**, because they're the layer playing on the in-between 16ths. Kicks and claps on
the beat never move.

> Try: load UK Garage (swing 63%), then drag swing down to 50%. The groove goes stiff. That shuffle *is* the
> genre.

In the lab, swing works like a time warp. Anything you write in code that falls between two 16ths is stretched
smoothly with them, so triplets and Euclidean patterns swing too.

## 4. Live coding

Live coding means making music by **typing patterns while they play**. It's a real performance practice (see
TidalCycles, Strudel and Algorave), and it's also the fastest way to understand rhythm: you write down what you
hear.

### The idea: one line per layer, one bar per pattern

```
kick  "x ~ x ~"
```

The text in quotes is **one bar** (also called one *cycle*), split **evenly** among its words:

- `"x ~ x ~"`: 4 steps, so each is a beat long. Hits on beats 1 and 3. `~` is a rest.
- `"x x x"`: 3 steps, so these are triplets: 3 evenly spaced hits in the bar.
- `"x"`: one hit, at the start of the bar.

### The notation

| Write | Means | Example |
|---|---|---|
| `x` | a hit (bass: a note name like `a1`; tabla: a bol like `dha`) | `"x ~ x ~"` |
| `~` | rest (silence) | |
| `[ ]` | squeeze a group into one step | `"[x x] x"` = two quick hits, then one |
| `*n` | repeat n times *inside* the step | `"x*4"` = four on the floor |
| `!n` | repeat n times as *separate* steps | `"x!3 ~"` = `"x x x ~"` |
| `< >` | play a **different choice each bar** | `"<a1 c2>"` = a1 this bar, c2 the next |
| `?` / `?0.3` | randomly drop the hit (50% / 30% chance), different each bar | `"[x?0.3 x]*8"` |
| `(k,n)` | Euclidean rhythm: k hits spread over n slots | `"x(3,8)"` |
| `(k,n,r)` | the same, rotated by r | `"x(3,8,2)"` |
| `,` | layer two patterns at once | `"[x*4, ~ x ~ x]"` |
| `^` `-` | acid only: accent / slide into the next note | `"a1 c2^ a2- g1"` |
| `//` | comment (ignored) | |

**Track names:** `kick` (or `bd`), `clap` (`cp`), `hat` (`hh`), `openhat` (`oh`), `bass`, `tabla`, `acid` (`tb`).
**Notes:** `a1 c2 f#1 eb2`; the number is the octave, and bass lives around octaves 1–2.

### Grids and code

The **16-step grid** and the **code** show the same music. Clicking the grid rewrites the code line, and
applying code redraws the grid. Some code can't be drawn exactly on 16 steps: triplets, randomness, or a pattern
that changes every bar. Those rows get an orange **code** badge, and the grid shows what's playing *this* bar.

### Applying changes in time

**Ctrl+Enter** (⌘+Enter on a Mac) applies the code. While playing, the change waits for **the next bar**, so it
always lands on the "one". That's how a DJ drops a new loop. If your code has an error, nothing changes: the old
groove keeps playing and the error shows the line and column.

> Try: load the Live code demo, change `hat "[x?0.3 x]*8"` to `hat "x(5,8)"` and press Ctrl+Enter.

## 5. Euclidean rhythms

`x(k,n)` means: **spread k hits as evenly as possible over n slots.**

If k divides n, it's simple: `x(4,16)` puts a hit every 4 slots, which is four on the floor. When it doesn't
divide evenly, the hits are spaced as evenly as whole slots allow, and that unevenness is what makes it groove:

```
x(3,8)  x . . x . . x .    the tresillo (Cuba), all over reggaeton, dancehall, UKG
x(5,8)  x . x x . x x .    the cinquillo (Cuba)
x(2,5)  x . x . .          a 5-beat feel used in many cultures
x(7,16) x . . x . x . x . . x . x . x .   a samba-like 16th pattern
```

In 2004, Godfried Toussaint showed that an algorithm for spacing timing pulses evenly (Bjorklund's, from
nuclear physics) produces many of the world's traditional rhythms. Hence the name "Euclidean": it's related to
Euclid's method for the greatest common divisor.

**Rotation** `x(3,8,2)` starts the same pattern 2 slots later in the bar. Same rhythm, different place relative
to the kick, so a completely different feel.

The 8 or 16 slots fill one bar, but the slot count doesn't have to match the grid. `x(5,7)` gives 7 slots per
bar, which floats across the beat (the grid shows it with a code badge).

> Try: `hat "x(5,8)"`, then `"x(5,8,1)"`, `"x(5,8,2)"`. Then `bass "a1(3,8) <c2 g1>"`.

## 6. Tabla and Teental

The **tabla** is a pair of hand drums from North India:

- **Dayan** (right hand): small, wooden, tuned to a precise pitch. The black spot (**syahi**) makes its
  overtones harmonic (1×, 2×, 3× the pitch), which is why it rings like a note.
- **Bayan** (left hand): big, metal, bass. Pressing the skin with the wrist bends its pitch **up**.

Tabla players speak rhythms as **bols** (syllables) before playing them:

| Bol | Stroke |
|---|---|
| `na`, `ta` | dayan, open ring on the rim |
| `tin`, `tun` | dayan, softer longer ring |
| `ti`, `te`, `ra`, `re`, `tit` | dayan, closed and dry |
| `ge`, `ghe`, `ga` | bayan, open boom (pitch rises) |
| `ke`, `ka`, `ki`, `kat` | bayan, closed slap |
| `dha` = na + ge, `dhin` = tin + ge, `dhi` = ti + ge | both hands together |

A **taal** is a rhythmic cycle; this lab is named after it. **Teental** is the most common:

- 16 **matras** (beats), in 4 **vibhags** (sections) of 4.
- **Sam**: beat 1, the strongest. Everyone lands here at the end of a phrase.
- **Khali** ("empty"): beat 9. The bayan drops out, so `dha` becomes `ta` and `dhin` becomes `tin`. You *hear* where
  you are in the cycle.
- **Theka**: the basic pattern that defines the taal:

```
dha dhin dhin dha | dha dhin dhin dha | dha tin tin ta | ta dhin dhin dha
X (sam)           | 2                 | 0 (khali)      | 3
```

Teental has the same shape as one bar of 16ths, which is why it slots so naturally into house and techno.

> Try: the Teental preset at 60 BPM, and say the bols out loud along with it. Then try Tabla Techno.
> These are synthesized approximations, not a sampled real tabla.

## 7. Synth anatomy

Nearly every bass and lead in electronic music comes from the same recipe, **subtractive synthesis**:
start with a bright, rich tone and **remove** what you don't want.

```
oscillator (+ sub)  ──►  low-pass filter  ──►  amp  ──►  out
  makes the tone          removes brightness     volume over time
                              ▲                    ▲
                       filter envelope        amp envelope (ADSR)
```

### Oscillator: the raw tone

A wave repeating at the note's pitch. A1 is 55 times per second (55 Hz); each octave up doubles it.

The wave's **shape** decides its **harmonics**: quieter copies of the note at 2×, 3×, 4×… the pitch. Harmonics
are what make a sound bright or dull.

| Wave | Harmonics | Sounds |
|---|---|---|
| **Sawtooth** | all of them | bright, buzzy, rich: the classic techno and acid bass |
| **Square** | odd ones only (1×, 3×, 5×…) | hollow, woody, "organ-ish" |
| **Triangle** | odd ones, very faint | soft, round |
| **Sine** | none | pure, a smooth hum, the sub bass |

**Sub**: a sine one octave below, for weight you *feel* more than hear. Use headphones; laptop speakers can't
play it.

### Filter: removing brightness

A **low-pass filter** lets lows pass and cuts highs.

- **Cutoff**: where the cutting starts. Down = darker, muffled; up = open, bright. **Sweeping the cutoff** is the
  most-used move in dance music.
- **Resonance**: a boost right *at* the cutoff, the bump in the curve. Low = smooth; high = whistling, nasal,
  "squelchy". With a moving filter, this is the sound of **acid** (the Roland TB-303).

In the app: the solid green line is the filter's shape, and the purple area is what's actually sounding. Turn the
cutoff down and watch the harmonics to the right of it disappear.

### Envelopes: change over each note

An **envelope** is a shape that runs once per note. The **amp envelope** shapes volume with four stages,
**ADSR**:

```
level
  1 ┤   /\
    │  /  \___________         ← sustain level (while key held)
    │ /               \
  0 ┼/─────────────────\────
     A  D     S        R
     ▲ key down        ▲ key up
```

- **Attack**: time to reach full volume. A few ms = punchy; hundreds of ms = swells in.
- **Decay**: time to fall to the sustain level.
- **Sustain**: the *level* held while the key is down (not a time).
- **Release**: time to fade after the key is let go.
- **Gate** (in the sequencer): how much of each step the "key" is held. Short = staccato, bouncy; long = legato.

The **filter envelope** moves the cutoff: each note starts with the filter opened up (**env amount**) and closes
back to the cutoff (**env decay**). Bright start, darker body: that's a "pluck" or a "pew".

### The sound presets, decoded

| Sound | Recipe | Why |
|---|---|---|
| **Pluck** | saw, low cutoff, strong short filter env | bright hit that closes fast |
| **Slide** | gliding from one note's pitch to the next without a new attack (`-` on the acid track) |
| **Sub** | sine, no filter movement | pure weight |
| **Deep house** | triangle + sub, gentle filter | warm and round |
| **Techno rumble** | saw + heavy sub, nearly closed filter, short notes | dark, leaves room for the kick |
| **Garage organ** | square + sub, short bouncy notes | hollow, organ-bass feel |
| **Squelch** | saw, high resonance, strong filter env | "yow" on every note: the road to acid |
| **Swell** | slow attack, long release | hear attack and release in isolation |

> Train your ears: the **Ear challenge** in the synth panel plays your sound (A) and a copy with one knob moved a
> lot (B). Name the knob. Start with Pluck. Cutoff and wave are the easiest to hear; release and sub are the
> hardest.

## 8. Acid (the TB-303)

### The story

The Roland **TB-303 Bass Line** (1981) was meant to be a robot bass player for guitarists practising alone. It
sounded nothing like a real bass, sold badly, and was discontinued after a few years, ending up cheap in
second-hand shops. In Chicago, producers bought it, turned the **resonance** up and twisted the **cutoff** while the
pattern played. The result was **acid house** (Phuture's "Acid Tracks", 1987), and later acid techno. Almost
every "squelchy" bassline since comes from that box or an imitation of it.

### What makes it sound like that

The 303 is a simple synth from section 7 (one oscillator, one filter, envelopes) with four special things:

1. **A 4-pole ladder filter with resonance.** The filter is 4 simple filters in a row, with the output fed back
   to the input. The feedback creates a sharp peak at the cutoff that whistles and squelches as the cutoff moves.
   Pushed far enough, the filter rings on its own.
2. **Accent** (`^`). An accented note is louder *and* its filter opens further. An accent circuit charges faster
   than it drains, so **accents close together build up**: each one gets more "wow" than the last.
3. **Slide** (`-`). The note holds into the next one and the pitch **glides** there, with no new attack. That's the
   liquid, rubbery "bweeoww" between notes.
4. **One voice.** It plays one note at a time. That's what makes slide possible: the voice just bends to the new
   pitch.

### The knobs

| Knob | Does | Listen for |
|---|---|---|
| **Saw / Square** | wave shape | saw = bright buzz; square = hollow rubber |
| **Cutoff** | how open the filter is | dark → bright. Riding this knob *is* the performance |
| **Resonance** | feedback = the peak at the cutoff | smooth → squelchy → whistling |
| **Env mod** | how far each note opens the filter | the "yow" at the start of every note |
| **Decay** | how fast the filter closes | tight clicks ↔ slow sweeps |
| **Accent** | how hard accented notes jump out | louder + extra "wow" on `^` notes |
| **Distortion** | the acid producer's pedal | grit, then scream |

### Writing acid lines

```
acid "a1 a1^ a2- c2 a1 [~ a1] g1^- a1 a1 d2^ a1- e2 ~ a1 c2^ a2-"
```

- Mostly the root note (a1) with octave jumps (a2) and a few other notes from the scale (c2, d2, e2, g1).
- **Accents** on a few off-beat notes give the line its push.
- **Slides** into octave jumps sound the most dramatic.
- Grid: **Ctrl/⌘-click** a cell cycles plain → accent → slide → both. Shift/Alt-click moves the note.
- Keyboard: set it to **Acid**, then hold one key and press another to slide; hold **Shift** for an accent.

### The performance

Acid is a **knob-turning** genre. A typical move: start with the cutoff low and resonance high, then open the
cutoff slowly over 16 bars into the drop, and close it again in the break. Push decay up for the peak. The pattern
barely changes; the sound evolves.

> Try: load Acid house and play. Do one slow cutoff sweep, bottom to top, over 16 bars. Then try the Acid Box ear
> challenge: spot the accented note, or the note that slides.

**Why it's written in Rust:** the filter's feedback loop has to be computed sample by sample, through a `tanh`
curve like an analog circuit, and accent and slide need a voice that remembers the previous note. The browser's
built-in filter can't do either, so the whole voice is Rust in an AudioWorklet (`engine/src/acid.rs`). It's an
approximation of the 303's character, not a circuit-exact clone.

## 9. Drive (distortion)

Drive pushes the whole mix into a soft curve (`tanh`): quiet parts get louder, peaks get rounded off. Rounding
the peaks *adds new harmonics*, which is heard as grit, warmth and loudness. Gentle drive = analog warmth; a lot =
industrial crunch.

It's custom sound math the browser doesn't have built in, so it's written in **Rust**, compiled to WebAssembly,
and runs on the audio thread (`engine/src/drive.rs`).

**Compressor and limiter**: after Drive, a **compressor** gently evens out the levels ("glue"), and a
**limiter** (a very fast, very strong compressor) stops any peak from going over full scale, so a kick, a tabla
boom and a bass note landing together can't clip the WAV.

## 10. Arranging a track (song mode)

A **track** is a loop that **changes over time**. The usual dance-music sections, each a multiple of 8 bars:

| Section | What happens | Why |
|---|---|---|
| **Intro** | kick + hats, simple | DJs mix the previous track out over this |
| **Build** | busier hats, rolls, often *no bass* | raises tension; holding back the bass makes the drop hit harder |
| **Drop** | everything in | the payoff |
| **Break** | kick out, something new (pads, tabla, vocal) | lets the dancefloor breathe; makes the next drop feel big |
| **Outro** | strips back like the intro | for the next DJ to mix in |

In code, each **scene** is a section and **song** arranges them:

```
hat   "[~ x]*8"            // shared: plays in every scene (unless a scene sets hat)

scene intro
kick  "x*4"

scene drop
kick  "x*4"
bass  "[~ ~ a1 ~]*4"

song "intro*8 drop*16 intro*8"    // *n = n bars
```

- Lines **before the first scene** are shared by all scenes. A scene can override a track, and `hat "~"`
  silences it.
- `< >` inside a scene counts bars *from the start of that section*, so `clap "<[~ x ~ x]!7 x*16>"` plays a clap
  roll on the 8th bar of the section, every time.
- The timeline: click a section to start there (or, while playing, jump there on the next bar). **Loop section**
  repeats the one you're working on.
- **Space** = play/pause (resumes from the current bar). **Stop** = back to the start.
- Without a `song` line, you get scene tabs: one scene loops, and clicking another switches on the next bar. That
  is live performance.

> Try: load Song demo, put on headphones, and count phrases. Then change `song` to make the break 16 bars, or
> add a second build before the last drop.

## 11. Keys, chords and melody

Drums and bass are the floor; chords and melody are the **mood**. This is the "music between the beats".

### Notes and the 12-note circle

Western music uses 12 notes, then repeats them an octave higher: C C# D D# E F F# G G# A A# B, then C again. Each
step is a **semitone** (one key on a piano, white or black). On a keyboard the pattern of 2 and 3 black keys repeats
every octave, which is how you find C: the white key just left of the 2 black keys.

### Keys and scales

A **key** is a home note (the **root**) plus a **scale**: 7 of the 12 notes that sound good together. Use only those
7 notes and nothing clashes.

| Scale | Steps from the root (semitones) | Sound | Where |
|---|---|---|---|
| **Minor** | 0 2 3 5 7 8 10 | dark, emotional | most techno, deep house, UK garage |
| **Major** | 0 2 4 5 7 9 11 | bright, happy | disco, French and classic house |
| **Dorian** | 0 2 3 5 7 9 10 | minor, but hopeful (a brighter 6th) | soulful and deep house |
| **Phrygian** | 0 1 3 5 7 8 10 | minor with a dark, tense 2nd | hard techno, industrial |

**A minor** uses only the white keys, starting from A, which makes it the easiest key on the Casio. Its
brighter twin **C major** uses the same white keys, starting from C.

### Chords: stacking every other note

A **chord** is 3 or more notes played together. Take a scale note, skip one, take the next, skip one, take the next:
that's a **triad**. In A minor, starting on A: A (skip B) C (skip D) E = **A minor (Am)**. Do the same from every
note of the scale and you get the key's 7 chords:

| Numeral | i | ii° | III | iv | v | VI | VII |
|---|---|---|---|---|---|---|---|
| **A minor** | Am | Bdim | C | Dm | Em | F | G |

**Roman numerals** name a chord by where it sits in the key, so a progression works in every key. **Upper case** =
major chord (bright), **lower case** = minor (dark), **°** = diminished (tense, rarely used in dance music). A
**major** chord has a big 3rd (4 semitones up), a **minor** chord a small one (3 semitones); that one note is the whole
difference between happy and sad.

**Sevenths and ninths**: keep stacking. One more note gives a **7th chord** (Am7 = A C E G), another a **9th**
(Am9). They sound warmer, jazzier and less "final": the sound of deep house and UK garage. In code: `i7`, `vi9`,
`am7`, `fmaj7`, `dm9`.

### Progressions

A **progression** is a few chords in a loop, usually one per bar or one per 2 bars. Ones to know:

| Progression | In A minor / C major | Feel |
|---|---|---|
| `i7 iv7` | Am7 Dm7 | a two-chord vamp: deep house |
| `i VI III VII` | Am F C G | big and emotional: melodic techno, trance |
| `i iv VI v` | Am Dm F Em | moving and soulful |
| `I V vi IV` | C G Am F | the most famous pop progression |
| `ii V I` | Dm7 G7 Cmaj7 | the jazz turnaround: tension, then home |

Dance music often uses just **one or two chords** for a whole track. Groove and sound matter more than
complicated harmony.

### In TaalLab

```
key    "a minor"
chords "<i7 iv7 vi7 v7>"     // one chord per bar
lead   "[~ e5] [~ c5] [~ ~ a4 ~] [~ <b4 a4 c5 g4>]"
```

- The **Harmony panel** sets the key (it rewrites the `key` line), shows the key's notes on a keyboard and its 7
  chords (click to hear), and puts common progressions on the chords track.
- On the grid, Shift/Alt-click steps a chord through the key's numerals, and a lead note along the scale, so it
  never leaves the key.
- **Pads** (slow attack, long release) hold under the beat; **stabs** (short) hit on the offbeat like a drum. Same
  chords, completely different track.

### Voicing (why chords don't sound muddy)

The same chord can be played with its notes in different orders and octaves (**inversions** and **voicings**).
TaalLab picks the arrangement closest to the middle of the keyboard (around A3), above the bass, so chord changes
move the notes as little as possible. Chords below about A2 turn to mud: low notes need space.

> Try: load Deep house chords, press play, and change the key in the Harmony panel. Then try Dorian, then Phrygian,
> with the same numerals. On the Casio: find A, play A-C-E together (Am), then D-F-A (Dm). That's `i iv`.

## 12. Sampling and vocal chops

A **sampler** plays back a recording. Almost every dance genre is built on samples: house took disco and gospel
vocals, UK garage chopped R&B vocals into new rhythms, techno loops a single stab.

- **Recording**: the Sampler panel records from your mic. The browser's call processing (echo cancellation, noise
  suppression, auto gain) is switched off: it's made for calls and ruins music. Silence at the start and end is
  trimmed off.
- **Importing**: drop a WAV/MP3 file on the panel (under 60 s; short phrases work best).
- **Chopping**: cut the sample into **slices**: *equal* slices (for loops that are in time) or *at each hit/syllable*
  (transients: where the loudness jumps up). Slices are `s1`, `s2`… in code; `x` is the whole sample.
- **Pitch** speeds it up or slows it down, like a record: +12 semitones = twice as fast = an octave up and half as
  long. Classic garage vocals are pitched up a few semitones ("chipmunk" vocals).
- **Choke**: a new hit cuts the one still playing, so chops stay tight and rhythmic.
- **Reverse**: backwards slices ("reverse swells") are a classic transition into a drop.

```
vox "[s1 ~ ~ s2] [~ s3 ~ ~] [s1 ~ s4 ~] [~ ~ <s5 s2> ~]"
```

**Recording tips**: a quiet room, close to the mic (a hand's width), one short phrase, and no clipping (keep the
meter out of the red). **The Casio without MIDI**: hold the mic near its speaker, or better, a small USB audio
interface from its headphone jack into the Mac. Record one chord or one note and play it from the vox track.

**Copyright**: anything you didn't make yourself (acapellas from records, film dialogue) is fine for practice, but
needs permission (a license, or a royalty-free sample pack) before you release a track.

> Try: record yourself saying "one two three four", chop at each syllable (4 slices), then write
> `vox "s4 ~ s1 [s2 s2]"` and listen to the words turn into rhythm.

## 13. Space: pan, reverb and delay

A mix has **width** and **depth**.

- **Pan** places a sound between the left and right speakers. Keep the **kick, bass and lead vocal in the centre**
  (they carry the energy, and clubs are often mono); spread hats, percussion, chords and backing sounds. Panned
  sounds stay the same loudness wherever you put them (equal-power panning).
- **Reverb** is the sound of a space: a sound bouncing off walls. Dry = close, in your face; wet = far away, big.
  TaalLab's reverb is a *convolution* reverb: it plays the mix through an "impulse response" (how a room answers a
  single click). Ours is generated: noise that fades out over the reverb time, with the highs fading first, as in a
  real room. **Size** = how long the room rings.
- **Delay** is an echo in time with the beat. The time follows the BPM; **dotted 1/8** (¾ of a beat) is the classic
  dance-music echo because it lands between the 16ths. **Feedback** = how many repeats. Our delay bounces left and
  right (**ping-pong**), and each repeat gets darker, like old tape echo.
- **Sends**: like on a mixing desk, there is **one** reverb and **one** delay, and each track *sends* some of its
  sound to them. Everything then sounds like it's in the same room, and the effect runs once instead of once per track.
- **No lows in the reverb**: the reverb and delay filter out the low end first. Reverb on a kick or bass turns the
  low end to mud, so keep those dry.

> Try: give the lead a delay send and one note becomes a rhythm. Put a big reverb on the chords and none on the
> drums: the chords move "behind" the beat. That front-to-back placement is mixing.

## 14. Exporting

- **Loop export** (1–16 bars): a **seamless loop** of the scene in view. The lab first renders one extra bar and
  throws it away, so the start of the file already contains the tails of the previous bar. Loop it in Ableton
  with no gap or click. This is the thing to sample, or to build a track around in a DAW.
- **Whole song**: the arrangement from silence to the end, plus 2 seconds so the last notes ring out. This is
  the thing to play, share, or DJ.
- **16-bit** = CD quality (with dither, a tiny noise that hides rounding errors). **24-bit** = studio standard,
  best for Ableton. **32-bit float** can't clip inside a DAW.
- Mute/solo, volumes, pan, sends, the synth and chord sounds, your sample and Drive are all included: what you hear
  is what you get. With reverb or delay on, loops warm up for longer, so the echoes from the end of the loop are
  already there at its start (seamless again).

## 15. Glossary

| Word | Meaning |
|---|---|
| **Accent** | a note played louder and brighter (`^` on the acid track) |
| **Acid** | music built around the squelchy TB-303 sound |
| **ADSR** | Attack, decay, sustain, release: the 4 stages of an envelope |
| **Bar** | 4 beats |
| **Bol** | a spoken tabla syllable (dha, tin, ke…) |
| **BPM** | beats per minute (tempo) |
| **Chop** | a slice cut from a sample, re-arranged into a new rhythm |
| **Chord** | 3 or more notes played together |
| **Cutoff** | where a filter starts removing frequencies |
| **Cycle** | one pass through a pattern; in TaalLab, one bar |
| **Delay** | an echo in time with the beat |
| **Drop** | the section where everything comes in |
| **Euclidean rhythm** | k hits spread as evenly as possible over n slots |
| **Gate** | how long a note is held, relative to its step |
| **Harmonics** | quieter copies of a note at 2×, 3×, 4×… its pitch; they make sounds bright |
| **Key** | a home note plus a scale: the 7 notes a track uses |
| **Khali** | the "empty" section of a taal (beat 9 of Teental), with no bass drum |
| **Ladder filter** | 4 filter stages in a row with feedback: the classic resonant synth filter |
| **Limiter** | a fast, strong compressor that stops peaks from clipping |
| **Matra** | one beat of a taal |
| **Offbeat** | halfway between two beats |
| **Oscillator** | the part of a synth that makes the raw tone |
| **Pan** | where a sound sits between the left and right speakers |
| **Phrase** | 8, 16 or 32 bars, the unit DJs count in |
| **Progression** | a loop of chords |
| **Resonance** | a boost at the filter's cutoff ("squelch") |
| **Sam** | beat 1 of a taal, the strongest |
| **Scene** | a named section of a song in TaalLab code |
| **Slide** | gliding from one note's pitch to the next without a new attack (`-` on the acid track) |
| **Sub** | a sine one octave below the note, for weight |
| **Swing** | delaying every second 16th for a bouncy feel |
| **Taal** | a rhythmic cycle in Indian classical music |
| **Theka** | the basic bol pattern that defines a taal |
| **Vibhag** | a section of a taal (Teental has 4 of 4 beats) |
