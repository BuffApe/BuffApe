// The prototype viewer loads its own strings in a language beyond English and Spanish on demand:
// a made-up string in the (empty) French loader shows in a viewer opened in French.
import { themes } from '@buffcore/tokens';
import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./lang/fr.ts', () => ({ default: { 'admin.prototype.list': 'Liste inventée' } }));

const { createPrototype } = await import('./index.ts');
const { prototypeLanguages } = await import('./lang/index.ts');

afterEach(() => vi.unstubAllGlobals());

describe("the prototype viewer's strings in a language loaded on demand", () => {
  it('shows the viewer in that language', async () => {
    vi.stubGlobal('navigator', { ...navigator, languages: ['fr-FR'] });
    window.history.replaceState(null, '', '/prototype');
    const Prototype = createPrototype({
      product: { name: 'demo', locales: ['en', 'fr'] },
      scenes: { scenes: [], flows: [] },
      views: {},
      theme: themes.neutral,
    });
    render(<Prototype />);
    // The scene list's label.
    await waitFor(() => expect(document.body.innerHTML).toContain('Liste inventée'));
  });

  it('has a loader for each of the seven, listing the files already translated', async () => {
    expect(Object.keys(prototypeLanguages).sort()).toEqual([
      'fr',
      'ja',
      'ko',
      'pt',
      'ru',
      'tr',
      'zh',
    ]);
    const korean = await prototypeLanguages.ko?.();
    expect(Object.keys(korean?.default ?? {}).length).toBeGreaterThan(0);
  });
});
