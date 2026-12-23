import type { Source } from '../ui';

export const SOURCE_NAMES: Record<Source, string> = {
  linkedin: 'LinkedIn',
  x: 'X',
  instagram: 'Instagram',
  youtube: 'YouTube',
  devfolio: 'Devfolio',
  unstop: 'Unstop',
  luma: 'Luma',
};

export const BROWSER_SOURCES: Source[] = ['linkedin', 'x', 'instagram', 'youtube'];
export const OPPORTUNITY_SOURCES: Source[] = ['devfolio', 'unstop', 'luma'];
export const ALL_SOURCES: Source[] = [...BROWSER_SOURCES, ...OPPORTUNITY_SOURCES];
