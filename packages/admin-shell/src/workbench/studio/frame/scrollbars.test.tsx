import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import { StudioFrame } from './StudioFrame.tsx';
import { STUDIO_SCROLLBARS } from './scrollbars.ts';

const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
const frame = (cover?: boolean) =>
  render(
    <I18nProvider translator={translator}>
      <StudioFrame
        product={{ name: 'Notes', branch: 'main', agent: { name: 'Claude Code', line: '' } }}
        level="guide"
        rail={{ form: 'loop', stage: 'plan' }}
        page="plan"
        dark={false}
        agent={{ name: 'Claude Code', about: 'Plan', messages: [] }}
        cover={cover}
      >
        <p>The page</p>
      </StudioFrame>
    </I18nProvider>,
  );

it('draws thin scroll bars in the theme colors only, for every panel inside the frame', () => {
  expect(STUDIO_SCROLLBARS).toContain('scrollbar-width:thin');
  expect(STUDIO_SCROLLBARS).toContain('[data-studio-frame] *');
  // Tokens only: each color is a theme variable (so light, dark and a host's theme follow) or none.
  const colors = [...STUDIO_SCROLLBARS.matchAll(/(?:scrollbar-color|background):([^;}]+)/g)].map(
    ([, value]) => value?.trim(),
  );
  expect(colors.length).toBeGreaterThan(2);
  // A part is a token, transparent, or a mix of two tokens (whose parentheses hold spaces).
  for (const value of colors)
    for (const part of value?.match(/color-mix\((?:[^()]|\([^()]*\))*\)|\S+/g) ?? [])
      expect(part).toMatch(
        /^(?:var\(--[a-z-]+\)|transparent|color-mix\(in srgb, var\(--[a-z-]+\) \d+%, var\(--[a-z-]+\)\))$/,
      );
  expect(STUDIO_SCROLLBARS).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
});

it.each([false, true])('puts the style on the frame (cover: %s)', (cover) => {
  const { container } = frame(cover);
  const root = container.querySelector('[data-studio-frame]');
  expect(root?.querySelector('style')?.textContent).toBe(STUDIO_SCROLLBARS);
});
