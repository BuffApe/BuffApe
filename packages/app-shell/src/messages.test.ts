// errorText: a failed call as one sentence, in the person's language.
import { createI18n } from '@buffcore/i18n';
import { ApiCallError } from '@buffcore/sdk';
import { describe, expect, it } from 'vitest';
import { shellCatalog } from './catalog.ts';
import { errorText } from './messages.ts';

const t = (locale: string) => createI18n({ catalogs: [shellCatalog], locale }).forLocale(locale);

describe('errorText', () => {
  it('uses the app’s own words when its catalogs have the key', () => {
    const error = new ApiCallError(403, {
      code: 'forbidden',
      messageKey: 'core.errors.forbidden',
      message: 'The server’s own words',
    });
    expect(errorText(error, t('en'))).toBe("You don't have access to this.");
  });

  it('shows the server’s sentence when the key is a module’s, which the app does not load', () => {
    const error = new ApiCallError(409, {
      code: 'set_state',
      messageKey: 'content.errors.setState.published',
      message: 'Este conjunto está publicado.',
    });
    expect(errorText(error, t('es'))).toBe('Este conjunto está publicado.');
  });

  it('says it cannot connect when no answer came', () => {
    expect(errorText(new TypeError('Failed to fetch'), t('en'))).toBe(t('en')('shell.offline'));
  });
});
