<script lang="ts">
  // A labelled slider. `log` makes the slider move in ratios (e.g. 40 Hz → 80 Hz
  // feels as far as 2 kHz → 4 kHz), which is how we hear pitch and time.

  let {
    label,
    value = $bindable(),
    min,
    max,
    log = false,
    step = 0.01,
    format,
    onfocus,
  }: {
    label: string;
    value: number;
    min: number;
    max: number;
    log?: boolean;
    step?: number;
    format: (v: number) => string;
    onfocus?: () => void;
  } = $props();

  const toSlider = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : v);
  const fromSlider = (s: number) => (log ? min * (max / min) ** s : s);

  function onInput(e: Event) {
    const s = Number((e.currentTarget as HTMLInputElement).value);
    const v = fromSlider(s);
    value = log ? Number(v.toPrecision(3)) : v;
  }
</script>

<label class="knob" onpointerenter={onfocus}>
  <span class="top"><span>{label}</span><b>{format(value)}</b></span>
  <input
    type="range"
    min={log ? 0 : min}
    max={log ? 1 : max}
    step={log ? 0.001 : step}
    value={toSlider(value)}
    oninput={onInput}
    onfocus={onfocus}
    aria-label={label}
  />
</label>

<style>
  .knob {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    font-size: 0.78rem;
    color: var(--muted);
    min-width: 8rem;
  }
  .top {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
  }
  b {
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
</style>
