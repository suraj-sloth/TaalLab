//! Drive: soft-clipping saturation.
//!
//! The sound gets pushed into a `tanh` curve. Quiet parts pass almost
//! unchanged, while loud peaks get rounded off instead of hard-clipped. That
//! adds harmonics (grit and warmth) and squashes the peaks. Turned up, it's the
//! start of an industrial techno sound.
//!
//! One knob, `amount` (0..1):
//! - `gain` = how hard the signal is pushed into the curve: 1x at 0, up to 25x at 1.
//! - `mix`  = how much of the distorted signal is heard. It fades in over the
//!   first quarter of the knob, so `amount = 0` is a true bypass.

/// Smoothing per sample for the `amount` knob, so turning it never clicks (zipper noise).
const SMOOTHING: f32 = 0.002;

pub struct Drive {
    /// The knob value actually in use, gliding towards the target.
    amount: f32,
}

impl Drive {
    pub const fn new() -> Self {
        Drive { amount: 0.0 }
    }

    /// Process `buf` in place.
    pub fn process(&mut self, buf: &mut [f32], target_amount: f32) {
        let target = target_amount.clamp(0.0, 1.0);
        for sample in buf.iter_mut() {
            self.amount += (target - self.amount) * SMOOTHING;
            let a = self.amount;

            let gain = 1.0 + 24.0 * a * a;
            let mix = (a * 4.0).min(1.0);

            let dry = *sample;
            // Dividing by tanh(gain) keeps a full-scale peak at full scale.
            let wet = (dry * gain).tanh() / gain.tanh();
            *sample = dry + (wet - dry) * mix;
        }
    }
}

impl Default for Drive {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine(n: usize) -> Vec<f32> {
        (0..n).map(|i| (i as f32 * 0.05).sin()).collect()
    }

    /// Run enough blocks for the smoothed knob to settle on its target.
    fn settled(amount: f32) -> Drive {
        let mut d = Drive::new();
        let mut scratch = vec![0.0; 128];
        for _ in 0..100 {
            d.process(&mut scratch, amount);
        }
        d
    }

    #[test]
    fn zero_amount_is_bypass() {
        let input = sine(512);
        let mut buf = input.clone();
        Drive::new().process(&mut buf, 0.0);
        assert_eq!(buf, input);
    }

    #[test]
    fn output_stays_within_full_scale() {
        let mut d = settled(1.0);
        let mut buf = sine(2048);
        d.process(&mut buf, 1.0);
        assert!(buf.iter().all(|s| s.abs() <= 1.0 + 1e-6));
    }

    #[test]
    fn drive_boosts_quiet_parts() {
        // Saturation squashes the dynamics, so a quiet sample comes out louder.
        let mut d = settled(1.0);
        let mut buf = vec![0.05; 128];
        d.process(&mut buf, 1.0);
        assert!(buf[127] > 0.5, "got {}", buf[127]);
    }

    #[test]
    fn symmetric_for_positive_and_negative() {
        let mut a = settled(0.7);
        let mut b = settled(0.7);
        let mut pos = vec![0.3; 64];
        let mut neg = vec![-0.3; 64];
        a.process(&mut pos, 0.7);
        b.process(&mut neg, 0.7);
        for (p, n) in pos.iter().zip(&neg) {
            assert!((p + n).abs() < 1e-6);
        }
    }

    #[test]
    fn knob_changes_are_smoothed() {
        // A jump from 0 to 1 must not reach full strength within a single sample.
        let mut d = Drive::new();
        let mut buf = vec![0.5; 1];
        d.process(&mut buf, 1.0);
        assert!((buf[0] - 0.5).abs() < 0.05, "jumped to {}", buf[0]);
    }
}
