type Mood = 'good' | 'bad' | '';

/** The small table of live numbers. Rows appear the first time they are set. */
export class DebugPanel {
  private rows = new Map<string, HTMLElement>();

  constructor(private list: HTMLElement) {}

  set(name: string, value: string, mood: Mood = '') {
    let cell = this.rows.get(name);
    if (!cell) {
      const label = document.createElement('dt');
      label.textContent = name;
      cell = document.createElement('dd');
      this.list.append(label, cell);
      this.rows.set(name, cell);
    }
    if (cell.textContent !== value) cell.textContent = value;
    if (cell.className !== mood) cell.className = mood;
  }
}

/** Counts how often something happens per second. */
export class RateCounter {
  private times: number[] = [];

  tick() {
    this.times.push(performance.now());
  }

  get perSecond(): number {
    const cutoff = performance.now() - 1000;
    while (this.times.length && this.times[0] < cutoff) this.times.shift();
    return this.times.length;
  }
}
