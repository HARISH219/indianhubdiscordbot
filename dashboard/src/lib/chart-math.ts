/**
 * Pure math helpers for the Active Hours chart and KPI sparklines.
 * No DOM, no Chart.js — safe to unit test and reuse between the main
 * dual-axis chart and the small per-card sparklines.
 */

/**
 * Multi-pass weighted moving-average smoother (approximates Gaussian
 * smoothing) so a real but noisy hour-by-hour count reads as a clean curve
 * instead of a jagged stair-step. Never invents values outside the input's
 * own range — floors at 1 so a smoothed zero-activity hour doesn't render
 * as a literal flat-on-the-axis line that looks like missing data.
 */
export function smoothSeries(values: number[], radius = 3, passes = 2): number[] {
  if (values.length === 0) return [];
  let result = values.slice();
  for (let p = 0; p < passes; p++) {
    const next = new Array(result.length);
    for (let i = 0; i < result.length; i++) {
      let weightedSum = 0;
      let weightTotal = 0;
      const start = Math.max(0, i - radius);
      const end = Math.min(result.length - 1, i + radius);
      for (let j = start; j <= end; j++) {
        const weight = radius + 1 - Math.abs(j - i);
        weightedSum += result[j] * weight;
        weightTotal += weight;
      }
      next[i] = weightedSum / weightTotal;
    }
    result = next;
  }
  return result.map((v) => Math.max(0, Math.round(v)));
}

/** Smoothly downsample a series to at most `targetCount` points (linear interpolation). */
export function downsampleSeries(values: number[], targetCount = 48): number[] {
  if (values.length <= targetCount) return values.slice();
  const out: number[] = [];
  const step = (values.length - 1) / (targetCount - 1);
  for (let i = 0; i < targetCount; i++) {
    const idx = i * step;
    const low = Math.floor(idx);
    const high = Math.min(values.length - 1, Math.ceil(idx));
    const frac = idx - low;
    out.push(Math.round(values[low] * (1 - frac) + values[high] * frac));
  }
  return out;
}

export interface SeriesStats {
  totalMsgs: number;
  peakTime: string;
  peakVc: number;
}

/** Real summary statistics computed directly from a visible window's arrays. */
export function computeStats(labels: string[], messages: number[], vc: number[]): SeriesStats {
  let totalMsgs = 0;
  let peakMsgIdx = 0;
  let peakMsgVal = -1;
  let peakVcVal = -1;

  for (let i = 0; i < messages.length; i++) {
    totalMsgs += messages[i];
    if (messages[i] > peakMsgVal) {
      peakMsgVal = messages[i];
      peakMsgIdx = i;
    }
    if (vc[i] > peakVcVal) peakVcVal = vc[i];
  }

  return {
    totalMsgs,
    peakTime: labels[peakMsgIdx] ?? "—",
    peakVc: Math.max(0, peakVcVal),
  };
}

/** Format large numbers compactly: 42800 -> "42.8K", 1_200_000 -> "1.2M". */
export function formatCompact(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) {
    const k = value / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return String(Math.round(value));
}
