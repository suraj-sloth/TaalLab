<script lang="ts">
  // Live view of one track: its spectrum (which frequencies, log scale) and its waveform.
  let { analyser, color = '#c6e94b' }: { analyser: () => AnalyserNode | null; color?: string } = $props();

  let specCanvas = $state<HTMLCanvasElement>();
  let waveCanvas = $state<HTMLCanvasElement>();
  const F_MIN = 20;
  const F_MAX = 16000;

  $effect(() => {
    let raf = 0;
    let spec: Float32Array<ArrayBuffer> | null = null;
    let wave: Float32Array<ArrayBuffer> | null = null;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const an = analyser();
      if (an && (!spec || spec.length !== an.frequencyBinCount)) {
        spec = new Float32Array(an.frequencyBinCount);
        wave = new Float32Array(an.fftSize);
      }
      if (an && spec && wave) {
        an.getFloatFrequencyData(spec);
        an.getFloatTimeDomainData(wave);
      }
      drawSpectrum(an, spec);
      drawWave(wave);
    };
    frame();
    return () => cancelAnimationFrame(raf);
  });

  function drawSpectrum(an: AnalyserNode | null, spec: Float32Array | null) {
    const c = specCanvas;
    if (!c) return;
    const g = c.getContext('2d')!;
    const { width: w, height: h } = c;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.3)';
    g.font = '10px system-ui';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
      const x = (Math.log(f / F_MIN) / Math.log(F_MAX / F_MIN)) * w;
      g.fillRect(x, 0, 1, h);
      g.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x + 2, h - 3);
    }
    if (!an || !spec) return;
    const binHz = an.context.sampleRate / an.fftSize;
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x < w; x++) {
      const f = F_MIN * (F_MAX / F_MIN) ** (x / w);
      const db = spec[Math.min(spec.length - 1, Math.round(f / binHz))];
      g.lineTo(x, h - ((Math.max(-100, db) + 100) / 85) * h);
    }
    g.lineTo(w, h);
    g.fillStyle = color + '88';
    g.fill();
  }

  function drawWave(wave: Float32Array | null) {
    const c = waveCanvas;
    if (!c) return;
    const g = c.getContext('2d')!;
    const { width: w, height: h } = c;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.fillRect(0, h / 2, w, 1);
    if (!wave) return;
    let start = 0;
    for (let i = 1; i < 1024; i++) {
      if (wave[i - 1] < 0 && wave[i] >= 0) {
        start = i;
        break;
      }
    }
    const n = 1600;
    let peak = 0.05;
    for (let i = start; i < start + n; i++) peak = Math.max(peak, Math.abs(wave[i]));
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const y = h / 2 - (wave[start + i] / peak) * (h / 2 - 4);
      if (i === 0) g.moveTo(0, y);
      else g.lineTo((i / n) * w, y);
    }
    g.strokeStyle = color;
    g.lineWidth = 2;
    g.stroke();
  }
</script>

<div class="scope">
  <canvas bind:this={specCanvas} width="420" height="100" aria-label="Spectrum"></canvas>
  <canvas bind:this={waveCanvas} width="300" height="100" aria-label="Waveform"></canvas>
</div>

<style>
  .scope {
    display: grid;
    grid-template-columns: 1.4fr 1fr;
    gap: 0.5rem;
  }
  canvas {
    width: 100%;
    height: auto;
    background: #0b0d11;
    border-radius: 6px;
  }
</style>
