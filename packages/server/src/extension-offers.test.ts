// The extension diagnostics speak the terminal's language: English and Spanish as before, and a
// language beyond them through its own file (`lang/<code>.ts`), English for the keys it lacks.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./lang/fr.ts', () => ({
  default: { 'extension.diagnostics.label': 'extension inventée {key}{packageName}' },
}));

const { extensionLabel } = await import('./extension-offers.ts');

describe("the extension diagnostics in the terminal's language", () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads a language from its own file', () => {
    vi.stubEnv('LC_ALL', '');
    vi.stubEnv('LANG', 'fr_FR.UTF-8');
    expect(extensionLabel('notes', '@acme/notes')).toBe('extension inventée notes (@acme/notes)');
  });

  it('keeps English and Spanish, and reads English for a language BuffCore lacks', () => {
    vi.stubEnv('LC_ALL', '');
    vi.stubEnv('LANG', 'en_US.UTF-8');
    const english = extensionLabel('notes');
    vi.stubEnv('LANG', 'de_DE.UTF-8');
    expect(extensionLabel('notes')).toBe(english);
    vi.stubEnv('LANG', 'es_ES.UTF-8');
    expect(extensionLabel('notes')).not.toBe(english);
    expect(extensionLabel('notes')).toContain('notes');
  });
});
