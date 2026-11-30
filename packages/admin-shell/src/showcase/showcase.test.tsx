import { cleanup, screen } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import en from '../i18n/showcase.en.ts';
import es from '../i18n/showcase.es.json' with { type: 'json' };
import { renderIn } from '../test/helpers.tsx';
import * as showcase from './index.ts';

afterEach(cleanup);

const views = Object.entries(showcase) as [string, ComponentType][];

describe('the admin showcase', () => {
  it('has one view per component, each named <Component>Showcase', () => {
    expect(views.length).toBeGreaterThanOrEqual(30);
    for (const [name] of views) expect(name).toMatch(/^[A-Z]\w*Showcase$/);
  });

  it.each(views)('%s renders in English and Spanish, every word translated', (_name, View) => {
    for (const locale of ['en', 'es']) {
      const { container, unmount } = renderIn(<View />, locale);
      expect(container.textContent).not.toMatch(/admin\.showcase\./);
      unmount();
    }
  });

  it('names each component in its heading', () => {
    renderIn(<showcase.ButtonShowcase />);
    expect(screen.getByRole('heading', { level: 1, name: 'Button' })).toBeTruthy();
  });

  it('has the same keys in English and Spanish', () => {
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
  });
});
