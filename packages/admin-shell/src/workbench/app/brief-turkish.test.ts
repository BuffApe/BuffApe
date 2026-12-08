// A person's words capitalized in the page's language: Turkish keeps its dotted capital İ.
import { afterEach, describe, expect, it } from 'vitest';
import { whoRow } from './brief-short.ts';

afterEach(() => {
  document.documentElement.lang = '';
});

describe('capitals in the reader’s language', () => {
  it('writes a Turkish i as İ when the page is Turkish', () => {
    document.documentElement.lang = 'tr';
    expect(whoRow('Gönüllüler (app): iki dokunuşla vardiya alır').note).toBe(
      'İki dokunuşla vardiya alır',
    );
  });

  it('writes I for the same letter in English', () => {
    document.documentElement.lang = 'en';
    expect(whoRow('Volunteers (app): in two taps').note).toBe('In two taps');
  });
});
