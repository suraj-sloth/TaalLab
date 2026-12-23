//! TaalLab DSP: custom sound code in Rust, compiled to WebAssembly and run
//! inside the browser's audio thread (AudioWorklets).
//!
//! How JS and Rust share audio (see `app/src/audio/worklets/`):
//! 1. Rust owns a small buffer in WebAssembly memory (`buffer_ptr`).
//! 2. Each block (128 samples), the worklet copies one channel of input into it.
//! 3. JS calls a `*_process` function; Rust processes the buffer in place.
//! 4. The worklet copies the result to the output.
//!
//! No memory is allocated while audio runs, so there are no garbage-collector pauses.
//! Each AudioWorklet node gets its own WebAssembly instance, so these statics
//! belong to one node only.

// `&mut *(&raw mut STATIC)` is deliberate: Rust 2024 forbids plain references to
// `static mut`, and going through a raw pointer is the sanctioned way.
#![allow(clippy::deref_addrof)]

pub mod acid;
pub mod drive;

pub use acid::{Acid, AcidKnobs};
pub use drive::Drive;

/// Samples per block. Web Audio renders in blocks of 128.
pub const BLOCK: usize = 128;
/// Channels handled per node (stereo).
pub const MAX_CHANNELS: usize = 2;

static mut BUFFER: [f32; BLOCK] = [0.0; BLOCK];
static mut DRIVES: [Drive; MAX_CHANNELS] = [Drive::new(), Drive::new()];

/// Address of the shared audio buffer inside WebAssembly memory.
#[unsafe(no_mangle)]
pub extern "C" fn buffer_ptr() -> *mut f32 {
    (&raw mut BUFFER).cast::<f32>()
}

/// Run Drive on the first `len` samples of the shared buffer, for one channel.
#[unsafe(no_mangle)]
pub extern "C" fn drive_process(channel: usize, len: usize, amount: f32) {
    let ch = channel.min(MAX_CHANNELS - 1);
    let len = len.min(BLOCK);
    // SAFETY: the audio thread is single-threaded, and JS never touches these
    // statics while this call runs; it only reads BUFFER after the call returns.
    unsafe {
        let buf = core::slice::from_raw_parts_mut(buffer_ptr(), len);
        let drives = &mut *(&raw mut DRIVES);
        drives[ch].process(buf, amount);
    }
}

// --- Acid voice ---------------------------------------------------------------
// The worklet writes three control signals (one value per sample) into these
// buffers, calls acid_process, then reads the audio from BUFFER.

static mut ACID: Acid = Acid::new();
static mut ACID_PITCH: [f32; BLOCK] = [45.0; BLOCK];
static mut ACID_GATE: [f32; BLOCK] = [0.0; BLOCK];
static mut ACID_ACCENT: [f32; BLOCK] = [0.0; BLOCK];

#[unsafe(no_mangle)]
pub extern "C" fn acid_pitch_ptr() -> *mut f32 {
    (&raw mut ACID_PITCH).cast::<f32>()
}

#[unsafe(no_mangle)]
pub extern "C" fn acid_gate_ptr() -> *mut f32 {
    (&raw mut ACID_GATE).cast::<f32>()
}

#[unsafe(no_mangle)]
pub extern "C" fn acid_accent_ptr() -> *mut f32 {
    (&raw mut ACID_ACCENT).cast::<f32>()
}

/// Render `len` samples of the acid voice into the shared BUFFER.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn acid_process(
    len: usize,
    sample_rate: f32,
    cutoff: f32,
    resonance: f32,
    env_mod: f32,
    decay: f32,
    accent: f32,
    square: u32,
    dist: f32,
) {
    let len = len.min(BLOCK);
    let knobs = AcidKnobs { cutoff, resonance, env_mod, decay, accent, square: square != 0, dist };
    // SAFETY: as in drive_process: single-threaded audio, JS only touches these
    // buffers between calls.
    unsafe {
        let acid = &mut *(&raw mut ACID);
        acid.set_sample_rate(sample_rate);
        let pitch = core::slice::from_raw_parts(acid_pitch_ptr(), len);
        let gate = core::slice::from_raw_parts(acid_gate_ptr(), len);
        let accent = core::slice::from_raw_parts(acid_accent_ptr(), len);
        let out = core::slice::from_raw_parts_mut(buffer_ptr(), len);
        acid.process(pitch, gate, accent, out, &knobs);
    }
}
