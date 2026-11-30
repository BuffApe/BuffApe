const systemFamilies = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'emoji',
  'math',
  'fangsong',
]);

/** A generic family that uses the platform's fonts. */
export const isSystemFont = (family: string): boolean => systemFamilies.has(family.toLowerCase());

/** A single CSS font-family name, with generic families emitted as keywords. */
export const cssFontFamily = (family: string): string =>
  isSystemFont(family) ? family : `"${family.replace(/["\\]/g, '\\$&')}"`;
