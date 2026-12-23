/**
 * The "One Euro" filter (Casiez, Roussel and Vogel, 2012): removes jitter without adding lag.
 *
 * Ordinary averaging forces a choice: steady but slow, or quick but shaky. This filter
 * changes its mind based on speed. When you hold still it averages a lot (jitter is easy to
 * see). When you move fast it barely averages (lag is easy to see, jitter isn't).
 */
export class OneEuroFilter {
  private value: number | null = null;
  private speed = 0;
  private lastTime = 0;

  /**
   * @param steadiness lower = calmer when still
   * @param quickness higher = less lag when moving
   */
  constructor(private steadiness: number, private quickness: number) {}

  next(raw: number, timeMs: number): number {
    const dt = Math.max((timeMs - this.lastTime) / 1000, 0.001);
    this.lastTime = timeMs;
    if (this.value === null || dt > 1) {
      this.speed = 0;
      return (this.value = raw);
    }
    this.speed += (((raw - this.value) / dt) - this.speed) * blendAmount(1, dt);
    const cutoff = this.steadiness + this.quickness * Math.abs(this.speed);
    this.value += (raw - this.value) * blendAmount(cutoff, dt);
    return this.value;
  }
}

/** How far to move towards the new value, for a given cutoff frequency (in Hz). */
function blendAmount(cutoff: number, dt: number): number {
  const r = 2 * Math.PI * cutoff * dt;
  return r / (r + 1);
}
