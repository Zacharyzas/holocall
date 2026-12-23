// Cleans up the raw numbers from the depth AI. Plain math, no AI in here.

/** Blend from an old value towards a new one. amount 0 = keep old, 1 = jump to new. */
const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;

/**
 * Turns raw depth into steady 0..1 values.
 *
 * Problem 1 - pulsing: the AI's numbers have no fixed units. The same wall may be 3.1 in
 * one frame and 3.4 in the next. If we stretched every frame to 0..1 separately, the whole
 * room would "breathe". So we remember the near and far limits and move them slowly.
 *
 * Problem 2 - flicker: every pixel wobbles slightly each frame. We average each pixel over
 * time, but if it changes a lot (you really moved) we follow at once so nothing leaves a trail.
 */
export class DepthCleaner {
  private near = 0;
  private far = 0;
  private previous: Float32Array | null = null;

  /** 0 = no smoothing, 1 = maximum. */
  smoothing = 0.6;

  clean(raw: Float32Array): Float32Array {
    const [far, near] = robustRange(raw);
    const firstFrame = this.previous?.length !== raw.length;
    const rangeSpeed = firstFrame ? 1 : 0.06;
    this.far = mix(this.far, far, rangeSpeed);
    this.near = mix(this.near, near, rangeSpeed);

    const scale = 1 / Math.max(this.near - this.far, 1e-3);
    const out = firstFrame ? new Float32Array(raw.length) : this.previous!;
    const calmAmount = 1 - this.smoothing * 0.92;

    for (let i = 0; i < raw.length; i++) {
      const value = Math.min(1, Math.max(0, (raw[i] - this.far) * scale));
      if (firstFrame) {
        out[i] = value;
        continue;
      }
      // Small change = probably noise, so blend gently. Big change = real motion, so jump.
      const change = Math.abs(value - out[i]);
      const motion = Math.min(1, Math.max(0, (change - 0.03) / 0.12));
      out[i] = mix(out[i], value, mix(calmAmount, 1, motion));
    }
    this.previous = out;
    return out;
  }
}

/**
 * The low and high ends of the data, ignoring the most extreme 1% on each side,
 * so a few broken pixels can't squash the whole picture.
 */
function robustRange(values: Float32Array): [low: number, high: number] {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!(max > min)) return [min, min + 1];

  const BINS = 256;
  const counts = new Uint32Array(BINS);
  const toBin = (BINS - 1) / (max - min);
  for (const v of values) counts[Math.floor((v - min) * toBin)]++;

  const skip = values.length * 0.01;
  let low = 0;
  for (let seen = counts[0]; seen < skip; seen += counts[low]) low++;
  let high = BINS - 1;
  for (let seen = counts[high]; seen < skip; seen += counts[high]) high--;
  return [min + low / toBin, min + (high + 1) / toBin];
}

/** Average depth over the pixels that are clearly part of the person. */
export function averagePersonDepth(depth: Float32Array, mask: Float32Array): number | null {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < depth.length; i++) {
    if (mask[i] > 0.8) {
      sum += depth[i];
      count++;
    }
  }
  // Under 1% of the picture is just noise, not a person.
  return count > depth.length * 0.01 ? sum / count : null;
}
