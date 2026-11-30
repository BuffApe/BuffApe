import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { PrototypeSnapshot } from './PrototypeSnapshot.tsx';

describe.each(['en', 'es'])('%s saved source failures', (locale) => {
  it.each([
    'ui.snapshot.readFailed',
    'Git could not read the saved source.',
    'Git no pudo leer el código guardado.',
    'future-reason',
    'Error: private key=secret at C:\\private\\source.ts',
    'Unknown',
    '',
    undefined,
  ])('uses only fixed sentences for %s', (failure) => {
    const mapped = failure?.startsWith('Git ') || failure === 'ui.snapshot.readFailed';
    const expected = mapped
      ? locale === 'es'
        ? 'Git no pudo leer el código guardado. Recarga la página.'
        : 'Git could not read the saved source. Reload the page.'
      : locale === 'es'
        ? 'No se pudo leer el código guardado. Recarga la página.'
        : 'The saved source could not be read. Reload the page.';
    render(
      <LoopLocale locale={locale}>
        <PrototypeSnapshot
          failure={failure}
          pending={false}
          record={{}}
          onSave={vi.fn()}
          onStart={vi.fn()}
          onStop={vi.fn()}
          onRecord={vi.fn()}
        />
      </LoopLocale>,
    );
    expect(screen.getByRole('alert').textContent).toBe(expected);
    expect(document.body.textContent).not.toMatch(
      /Unknown|Desconocido|private|secret|future-reason|ui\.snapshot/,
    );
  });
});
