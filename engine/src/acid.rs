//! Acid: a TB-303-style bass voice (one note at a time).
//!
//! ```text
//!  oscillator ──► 4-pole ladder filter ──► amp ──► distortion
//!  saw/square     resonance = feedback      ▲
//!   ▲ slide         ▲ cutoff ◄── filter env (decay) + accent sweep
//!   pitch
//! ```
//!
//! Why this is in Rust and not built from Web Audio nodes:
//! - The filter is 4 one-pole stages with **feedback** from the output back to
//!   the input, run through a `tanh` curve. That feedback loop has to be
//!   computed sample by sample; the browser's BiquadFilter can't do it.
//! - **Slide** and **accent** depend on what the previous note did (was the gate
//!   still held? were the last notes accented?). That's state a voice keeps
//!   from note to note, which a one-node-per-note design doesn't have.
//!
//! The sequencer drives it like the real thing, with three control signals:
//! `pitch` (MIDI note), `gate` (key down = 1) and `accent` (0/1). A new note
//! starts when the gate goes from 0 to 1. If the gate is still 1 when the pitch
//! changes, the note **slides** to the new pitch without restarting.

use crate::Drive;
use core::f64::consts::PI;

/// The voice's knobs (from the Acid Box panel).
#[derive(Clone, Copy, Debug)]
pub struct AcidKnobs {
    /// Filter cutoff in Hz, before the envelope opens it.
    pub cutoff: f32,
    /// Resonance 0..1 (feedback; near 1 the filter almost sings by itself).
    pub resonance: f32,
    /// How far the filter envelope opens the cutoff, 0..1 (up to 4 octaves).
    pub env_mod: f32,
    /// Filter envelope decay in seconds (accented notes use a short fixed decay, as on a 303).
    pub decay: f32,
    /// Accent strength 0..1: extra volume and an extra filter "wow" on accented notes.
    pub accent: f32,
    /// false = sawtooth, true = square.
    pub square: bool,
    /// Distortion 0..1 after the voice (the classic acid pedal).
    pub dist: f32,
}

impl Default for AcidKnobs {
    fn default() -> Self {
        AcidKnobs { cutoff: 400.0, resonance: 0.7, env_mod: 0.6, decay: 0.5, accent: 0.7, square: false, dist: 0.0 }
    }
}

/// Glide time constant for slides (a 303 slides in roughly 60 ms).
const SLIDE_TAU_S: f64 = 0.02;
const ATTACK_TAU_S: f64 = 0.001;
const RELEASE_TAU_S: f64 = 0.004;
/// Accented notes always decay this fast, whatever the Decay knob says.
const ACCENT_DECAY_S: f64 = 0.2;
/// The accent "sweep" charges fast and leaks slowly, so accents in a row build up.
const SWEEP_CHARGE_TAU_S: f64 = 0.01;
const SWEEP_LEAK_TAU_S: f64 = 0.15;
/// Max envelope opening, in octaves above the cutoff.
const ENV_OCTAVES: f64 = 4.0;
const ACCENT_OCTAVES: f64 = 2.5;
/// Feedback at resonance = 1. A 4-pole ladder self-oscillates at 4.
const MAX_FEEDBACK: f64 = 3.9;
const OUTPUT_GAIN: f64 = 0.55;

pub struct Acid {
    sr: f64,
    /// Oscillator phase 0..1.
    phase: f64,
    /// The pitch actually playing (MIDI, fractional while sliding).
    pitch: f64,
    gate_was_on: bool,
    /// Amp envelope 0..1.
    amp: f64,
    /// Filter envelope 0..1 (the 303's "MEG").
    env: f64,
    /// 1 if the current note is accented (times the Accent knob).
    accent_level: f64,
    accent_sweep: f64,
    /// Ladder filter: the 4 one-pole stages' memories.
    stages: [f64; 4],
    /// Smoothed knobs, so turning them never zippers.
    cutoff: f64,
    resonance: f64,
    drive: Drive,
}

/// Per-sample smoothing for knob moves.
const KNOB_SMOOTHING: f64 = 0.002;

impl Acid {
    pub const fn new() -> Self {
        Acid {
            sr: 44100.0,
            phase: 0.0,
            pitch: 45.0,
            gate_was_on: false,
            amp: 0.0,
            env: 0.0,
            accent_level: 0.0,
            accent_sweep: 0.0,
            stages: [0.0; 4],
            cutoff: 400.0,
            resonance: 0.7,
            drive: Drive::new(),
        }
    }

    pub fn set_sample_rate(&mut self, sr: f32) {
        if sr > 0.0 {
            self.sr = sr as f64;
        }
    }

    /// One-pole smoothing coefficient for a time constant in seconds.
    fn coef(&self, tau_s: f64) -> f64 {
        1.0 - (-1.0 / (tau_s * self.sr)).exp()
    }

    /// Render `out.len()` samples. `pitch`, `gate` and `accent` give one value per sample.
    pub fn process(&mut self, pitch: &[f32], gate: &[f32], accent: &[f32], out: &mut [f32], k: &AcidKnobs) {
        let slide = self.coef(SLIDE_TAU_S);
        let attack = self.coef(ATTACK_TAU_S);
        let release = self.coef(RELEASE_TAU_S);
        let charge = self.coef(SWEEP_CHARGE_TAU_S);
        let leak = self.coef(SWEEP_LEAK_TAU_S);
        let cutoff_target = (k.cutoff as f64).clamp(20.0, 12000.0);
        let reso_target = (k.resonance as f64).clamp(0.0, 1.0);
        let env_mod = (k.env_mod as f64).clamp(0.0, 1.0);
        let accent_amount = (k.accent as f64).clamp(0.0, 1.0);
        // "decay = d seconds" means ~95% decayed after d, i.e. 3 time constants.
        let decay_normal = (-3.0 / ((k.decay as f64).max(0.02) * self.sr)).exp();
        let decay_accent = (-3.0 / (ACCENT_DECAY_S * self.sr)).exp();
        let nyquist_guard = self.sr * 0.45;

        for (i, sample) in out.iter_mut().enumerate() {
            let target = pitch[i] as f64;
            let gate_on = gate[i] > 0.5;

            // --- Note logic: a rising gate starts a note; a held gate slides.
            if gate_on && !self.gate_was_on {
                self.pitch = target;
                self.env = 1.0;
                self.accent_level = if accent[i] > 0.5 { accent_amount } else { 0.0 };
            } else if gate_on {
                self.pitch += (target - self.pitch) * slide;
            }
            self.gate_was_on = gate_on;

            // --- Envelopes.
            let amp_target = if gate_on { 1.0 } else { 0.0 };
            self.amp += (amp_target - self.amp) * if gate_on { attack } else { release };
            self.env *= if self.accent_level > 0.0 { decay_accent } else { decay_normal };
            let sweep_target = self.env * self.accent_level;
            self.accent_sweep += (sweep_target - self.accent_sweep) * if sweep_target > self.accent_sweep { charge } else { leak };

            // --- Oscillator (band-limited with polyBLEP, so high notes don't alias).
            let hz = 440.0 * ((self.pitch - 69.0) / 12.0).exp2();
            let dt = (hz / self.sr).min(0.5);
            let osc = if k.square {
                // A square is a saw minus the same saw half a cycle later.
                saw(self.phase, dt) - saw((self.phase + 0.5).fract(), dt)
            } else {
                saw(self.phase, dt)
            };
            self.phase = (self.phase + dt).fract();

            // --- Ladder filter.
            self.cutoff += (cutoff_target - self.cutoff) * KNOB_SMOOTHING;
            self.resonance += (reso_target - self.resonance) * KNOB_SMOOTHING;
            let octaves = env_mod * ENV_OCTAVES * self.env + ACCENT_OCTAVES * self.accent_sweep;
            let fc = (self.cutoff * octaves.exp2()).clamp(20.0, nyquist_guard);
            let y = self.ladder(osc, fc, self.resonance * MAX_FEEDBACK);

            // --- Amp: accented notes are louder too.
            let gain = self.amp * (1.0 + self.accent_level) * OUTPUT_GAIN;
            *sample = (y * gain) as f32;
            if self.amp < 1e-9 {
                self.amp = 0.0;
            }
        }
        // The classic acid move: run the whole thing through a distortion pedal.
        self.drive.process(out, k.dist);
    }

    /// One sample through a 4-pole "zero-delay feedback" ladder low-pass with
    /// resonance `k` (0..4). Each stage is a one-pole low-pass; `k` feeds the
    /// output back, inverted, to the input, which makes a peak at the cutoff.
    /// The feedback is solved exactly for this sample (no one-sample delay, so
    /// tuning and resonance stay right at high cutoffs), then saturated with tanh
    /// like the transistors in an analog ladder.
    fn ladder(&mut self, x: f64, fc: f64, k: f64) -> f64 {
        let g = (PI * fc / self.sr).tan();
        let big_g = g / (1.0 + g);
        let s = self.stages.map(|v| v / (1.0 + g));
        // Output if the input were 0: what the stages' memories alone contribute.
        let sigma = big_g * big_g * big_g * s[0] + big_g * big_g * s[1] + big_g * s[2] + s[3];
        let g4 = big_g * big_g * big_g * big_g;
        // A little input boost offsets the bass the feedback takes away.
        let input = x * (1.0 + 0.3 * k) + 1e-18; // tiny offset avoids denormals in silence
        let u = ((input - k * sigma) / (1.0 + k * g4)).tanh();

        let mut v_in = u;
        for st in self.stages.iter_mut() {
            let v = (v_in - *st) * big_g;
            let y = v + *st;
            *st = y + v;
            v_in = y;
        }
        v_in
    }

    #[cfg(test)]
    fn pitch(&self) -> f64 {
        self.pitch
    }
}

impl Default for Acid {
    fn default() -> Self {
        Self::new()
    }
}

/// Band-limited sawtooth: a naive ramp with the jump smoothed (polyBLEP).
fn saw(phase: f64, dt: f64) -> f64 {
    2.0 * phase - 1.0 - poly_blep(phase, dt)
}

fn poly_blep(t: f64, dt: f64) -> f64 {
    if t < dt {
        let x = t / dt;
        x + x - x * x - 1.0
    } else if t > 1.0 - dt {
        let x = (t - 1.0) / dt;
        x * x + x + x + 1.0
    } else {
        0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: f32 = 44100.0;

    /// Render `n` samples with constant pitch/gate/accent.
    fn run(a: &mut Acid, n: usize, pitch: f32, gate: f32, accent: f32, k: &AcidKnobs) -> Vec<f32> {
        let mut out = vec![0.0; n];
        for chunk in out.chunks_mut(128) {
            let len = chunk.len();
            a.process(&vec![pitch; len], &vec![gate; len], &vec![accent; len], chunk, k);
        }
        out
    }

    fn rms(x: &[f32]) -> f32 {
        (x.iter().map(|v| v * v).sum::<f32>() / x.len() as f32).sqrt()
    }

    /// Rough brightness: how much the signal changes sample to sample.
    fn brightness(x: &[f32]) -> f32 {
        let d: Vec<f32> = x.windows(2).map(|w| w[1] - w[0]).collect();
        rms(&d) / rms(x).max(1e-9)
    }

    fn voice() -> Acid {
        let mut a = Acid::new();
        a.set_sample_rate(SR);
        a
    }

    #[test]
    fn silent_without_gate() {
        let mut a = voice();
        let out = run(&mut a, 4410, 45.0, 0.0, 0.0, &AcidKnobs::default());
        assert!(rms(&out) < 1e-6);
    }

    #[test]
    fn plays_and_stays_bounded_at_extreme_settings() {
        for reso in [0.0, 0.5, 1.0] {
            for cutoff in [40.0, 800.0, 12000.0] {
                for dist in [0.0, 1.0] {
                    let k = AcidKnobs { cutoff, resonance: reso, env_mod: 1.0, accent: 1.0, dist, ..Default::default() };
                    let mut a = voice();
                    let out = run(&mut a, 22050, 33.0, 1.0, 1.0, &k);
                    let peak = out.iter().fold(0.0f32, |m, v| m.max(v.abs()));
                    assert!(out.iter().all(|v| v.is_finite()), "non-finite output");
                    assert!(peak < 2.0, "peak {peak} at reso {reso} cutoff {cutoff}");
                    assert!(rms(&out) > 0.001, "silent at reso {reso} cutoff {cutoff}");
                }
            }
        }
    }

    #[test]
    fn cutoff_controls_brightness() {
        let dark = AcidKnobs { cutoff: 150.0, env_mod: 0.0, resonance: 0.0, ..Default::default() };
        let bright = AcidKnobs { cutoff: 6000.0, ..dark };
        let d = brightness(&run(&mut voice(), 8820, 45.0, 1.0, 0.0, &dark));
        let b = brightness(&run(&mut voice(), 8820, 45.0, 1.0, 0.0, &bright));
        assert!(b > d * 3.0, "bright {b} vs dark {d}");
    }

    #[test]
    fn held_gate_slides_new_gate_jumps() {
        let k = AcidKnobs::default();
        let mut a = voice();
        run(&mut a, 2000, 45.0, 1.0, 0.0, &k);
        // Gate still held, pitch changes: it glides.
        run(&mut a, 10, 57.0, 1.0, 0.0, &k);
        assert!(a.pitch() > 45.0 && a.pitch() < 50.0, "after 10 samples: {}", a.pitch());
        run(&mut a, (0.1 * SR) as usize, 57.0, 1.0, 0.0, &k);
        assert!((a.pitch() - 57.0).abs() < 0.1, "after 100 ms: {}", a.pitch());
        // Gate released, then a new note: it jumps straight there.
        run(&mut a, 100, 57.0, 0.0, 0.0, &k);
        run(&mut a, 1, 40.0, 1.0, 0.0, &k);
        assert_eq!(a.pitch(), 40.0);
    }

    #[test]
    fn accent_is_louder() {
        let k = AcidKnobs::default();
        let plain = rms(&run(&mut voice(), 4410, 45.0, 1.0, 0.0, &k));
        let accented = rms(&run(&mut voice(), 4410, 45.0, 1.0, 1.0, &k));
        assert!(accented > plain * 1.3, "accent {accented} vs plain {plain}");
    }

    #[test]
    fn accents_in_a_row_build_up() {
        // Several accented notes in a row: the filter opens further each time (the "wow").
        let k = AcidKnobs { env_mod: 0.0, ..Default::default() };
        let mut a = voice();
        let mut peaks = vec![];
        for _ in 0..4 {
            run(&mut a, 2205, 45.0, 1.0, 1.0, &k); // 50 ms note
            peaks.push(a.accent_sweep);
            run(&mut a, 2205, 45.0, 0.0, 1.0, &k); // 50 ms gap
        }
        assert!(peaks[3] > peaks[0] * 1.05, "sweep peaks {peaks:?}");
    }

    #[test]
    fn retrigger_restarts_filter_envelope() {
        let k = AcidKnobs::default();
        let mut a = voice();
        run(&mut a, 44100, 45.0, 1.0, 0.0, &k); // 1 s = 2x the 0.5 s decay
        assert!(a.env < 0.01, "env after 1 s: {}", a.env);
        run(&mut a, 100, 45.0, 0.0, 0.0, &k);
        run(&mut a, 1, 45.0, 1.0, 0.0, &k);
        assert!(a.env > 0.99);
    }
}
