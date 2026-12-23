// The tuning sliders. Values are remembered in this browser between visits.
import type { DepthDetail } from '../ai/messages';

export interface Settings {
  strength: number;
  smoothing: number;
  edgeCut: number;
  detail: DepthDetail;
}

const DEFAULTS: Settings = { strength: 30, smoothing: 60, edgeCut: 10, detail: 'balanced' };
const STORAGE_KEY = 'holocall-tuning-2';

const SLIDERS = [
  { key: 'strength', label: 'Depth strength', max: 80, unit: ' cm' },
  { key: 'smoothing', label: 'Smoothing', max: 100, unit: '%' },
  { key: 'edgeCut', label: 'Edge cut', max: 100, unit: '%' },
] as const;

/** Builds the sliders, and calls onChange now and whenever something changes. */
export function setUpSettings(onChange: (settings: Settings) => void) {
  const settings: Settings = { ...DEFAULTS, ...readSaved() };
  const detail = document.querySelector<HTMLSelectElement>('#detail')!;
  const refreshers: (() => void)[] = [() => (detail.value = settings.detail)];

  const changed = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    refreshers.forEach((refresh) => refresh());
    onChange(settings);
  };

  for (const { key, label, max, unit } of SLIDERS) {
    const field = document.createElement('label');
    field.className = 'field';
    field.innerHTML = `<span>${label}</span><output></output><input type="range" min="0" max="${max}">`;
    const input = field.querySelector('input')!;
    const output = field.querySelector('output')!;
    input.addEventListener('input', () => {
      settings[key] = Number(input.value);
      changed();
    });
    refreshers.push(() => {
      input.value = String(settings[key]);
      output.textContent = `${settings[key]}${unit}`;
    });
    document.querySelector('#sliders')!.append(field);
  }

  detail.addEventListener('change', () => {
    settings.detail = detail.value as DepthDetail;
    changed();
  });
  document.querySelector('#reset-settings')!.addEventListener('click', () => {
    Object.assign(settings, DEFAULTS);
    changed();
  });
  changed();
  return settings;
}

function readSaved(): Partial<Settings> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
  } catch {
    return {};
  }
}
