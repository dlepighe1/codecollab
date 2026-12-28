import type { DashboardTheme } from '../types';

export const APP_THEMES = ['Light', 'Dark'] as const satisfies readonly DashboardTheme[];

/** Migrate the older multi-palette dashboard values into the new two-mode shell. */
export const normalizeAppTheme = (value: unknown): DashboardTheme => {
  if (value === 'Light') return 'Light';
  if (value === 'Dark' || value === 'Default' || value === 'Ocean' || value === 'Vector' || value === 'Galaxy' || value === 'BlueSky' || value === 'Nebula') {
    return 'Dark';
  }
  return 'Light';
};
