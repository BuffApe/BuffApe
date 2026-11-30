import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StudioRoot } from './mount.tsx';

const fetch = async () => new Response('{}', { status: 403 });

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('lang');
});

describe('the studio language', () => {
  it.each([
    ['es', ['en-US'], /casi siempre porque/],
    ['en', ['es-MX'], /usually because/],
  ])('uses the explicit %s locale before the browser', async (locale, languages, text) => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
    render(<StudioRoot token="t" locale={locale} fetch={fetch} />);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(document.documentElement.lang).toBe(locale);
  });

  it.each([
    [['fr-FR', 'es-MX'], 'es', /casi siempre porque/],
    [['en-GB'], 'en', /usually because/],
  ])('without a locale uses browser languages %j', async (languages, locale, text) => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
    render(<StudioRoot token="t" fetch={fetch} />);
    expect(await screen.findByText(text)).toBeTruthy();
    expect(document.documentElement.lang).toBe(locale);
  });

  it('follows a host changing its explicit locale', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-US']);
    const { rerender } = render(<StudioRoot token="t" locale="en" fetch={fetch} />);
    expect(await screen.findByText(/usually because/)).toBeTruthy();
    rerender(<StudioRoot token="t" locale="es" fetch={fetch} />);
    expect(await screen.findByText(/casi siempre porque/)).toBeTruthy();
    expect(document.documentElement.lang).toBe('es');
  });
});
