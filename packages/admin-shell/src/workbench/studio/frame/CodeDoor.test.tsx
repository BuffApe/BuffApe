import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { readableText } from '../../../test/helpers.tsx';
import { workbenchCatalog } from '../../catalog.ts';
import { CodeDoor } from './CodeDoor.tsx';

const draw = (ui: React.ReactElement, locale = 'en') =>
  render(
    <I18nProvider
      translator={createI18n({ catalogs: [adminCatalog, workbenchCatalog], locale, pseudo: true })}
    >
      {ui}
    </I18nProvider>,
  );

describe('the approved code door (U18)', () => {
  it('puts the code field and Continue under the sentence, and sends the typed code', () => {
    const go = vi.fn();
    draw(<CodeDoor code="K7Q-4M2" minutes={5} onContinue={go} />);
    const field = screen.getByLabelText('Type the code pnpm ape ui printed in your terminal');
    expect(field).toHaveProperty('value', 'K7Q-4M2');
    expect(screen.getByText("It works once, for 5 minutes after it's printed.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(go).toHaveBeenCalledWith('K7Q-4M2');
    // A pasted code with a space around it is never cut off: the build normalises it.
    expect(field.getAttribute('maxlength')).toBeNull();
  });

  it('keeps the field with one sentence when the code is wrong or expired', () => {
    draw(<CodeDoor code="K7Q-4N2" wrong minutes={5} onContinue={() => {}} />);
    const field = screen.getByLabelText('Type the code pnpm ape ui printed in your terminal');
    expect(field).toHaveProperty('value', 'K7Q-4N2');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/That code doesn't work: it's mistyped, used or expired/)).toBeTruthy();
    expect(screen.queryByText(/It works once/)).toBeNull();
  });

  it.each(['en', 'es', 'en-XA'])('finds every string in %s', (locale) => {
    const { container } = draw(<CodeDoor code="K7Q-4M2" wrong minutes={5} />, locale);
    expect(readableText(container).filter((text) => /workbench\./.test(text))).toEqual([]);
  });
});
