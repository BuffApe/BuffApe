// Tones: the semantic colour variables a component reads for each tone.

export type Tone = 'neutral' | 'brand' | 'success' | 'attention' | 'error' | 'info' | 'not-started';

export function toneVars(tone: Tone = 'neutral') {
  if (tone === 'neutral') {
    return {
      tint: 'var(--surface-sunken)',
      strong: 'var(--surface-hover)',
      border: 'var(--border-default)',
      solid: 'var(--text-subtle)',
      on: 'var(--text-inverse)',
      ink: 'var(--text-body)',
    };
  }
  const p = `--${tone}`;
  return {
    tint: `var(${p}-tint)`,
    strong: `var(${p}-tint-strong)`,
    border: `var(${p}-border)`,
    solid: `var(${p}-solid)`,
    on: `var(${p}-on-solid)`,
    ink: `var(${p}-ink)`,
  };
}
