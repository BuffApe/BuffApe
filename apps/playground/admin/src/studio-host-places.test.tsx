import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../../packages/admin-shell/src/i18n/index.ts';
import { studioCatalog } from '../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import {
  dataWords,
  hardCodedText,
  intlWords,
} from '../../../../packages/cli/src/commands/prototype/checks.ts';
import { studioHostPlacesScenes } from '../../prototype/studio-host-places.ts';
import type { StudioHostPlacesProps } from '../../prototype/studio-host-places-data.ts';
import { StudioHostPlaces } from '../../prototype/studio-host-places-view.tsx';

// Each test draws whole studio pages: well under a second here, over 5 s on a busy CI runner.
vi.setConfig({ testTimeout: 30_000 });

type Scene = (typeof studioHostPlacesScenes)[number];
const propsOf = (scene: Scene) => JSON.parse(JSON.stringify(scene.props)) as StudioHostPlacesProps;
const byKey = (key: string) => studioHostPlacesScenes.find((scene) => scene.key === key) as Scene;
function draw(scene: Scene, locale = 'en') {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true });
  return renderToStaticMarkup(
    <I18nProvider translator={translator}>
      <StudioHostPlaces {...propsOf(scene)} />
    </I18nProvider>,
  );
}

function texts(html: string) {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/<[^>]*>/g, '\n')
    .split('\n')
    .map((text) =>
      text
        .replace(
          /&(?:#(x[\da-f]+|\d+)|(amp|lt|gt|quot|apos));/gi,
          (_, number: string | undefined, name: string) =>
            number
              ? String.fromCodePoint(
                  Number.parseInt(
                    number.startsWith('x') ? number.slice(1) : number,
                    number.startsWith('x') ? 16 : 10,
                  ),
                )
              : (entities[name] ?? ''),
        )
        .trim(),
    )
    .filter(Boolean);
}

describe('host places drawings', () => {
  it('has the four scenes', () => {
    expect(studioHostPlacesScenes.map((scene) => scene.key)).toEqual([
      'studio-host-setup-end',
      'studio-host-issues-top',
      'studio-host-setup-phone',
      'studio-host-setup-none',
    ]);
    expect(byKey('studio-host-setup-phone').frame).toBe('phone');
  });

  it.each(studioHostPlacesScenes)('$key carries its sample words in props', (scene) => {
    const visible = texts(draw(scene, 'en-XA'));
    // Dates are Intl's words; the checklist's last line names the one command it points at.
    const shown = new Set([...intlWords(), ...dataWords('ape setup test')]);
    const allowed = (data: unknown) => new Set([...dataWords(data), ...shown]);
    expect(hardCodedText(visible, allowed(scene.props))).toEqual([]);
    expect(hardCodedText(visible, allowed({ state: propsOf(scene).state }))).not.toEqual([]);
  });

  it.each(['en', 'es'])('draws a host section last on Setup in %s', (locale) => {
    const html = draw(byKey('studio-host-setup-end'), locale);
    expect(html).toContain('data-studio-place="setup.end"');
    expect(html).not.toContain('data-studio-place="issues.top"');
    expect(html).toContain(locale === 'en' ? 'Billing' : 'Facturación');
    // The host section comes after the page's own last panel.
    expect(html.indexOf('data-studio-place="setup.end"')).toBeGreaterThan(
      html.indexOf(locale === 'en' ? 'ape setup test' : 'ape setup test'),
    );
  });

  it.each(['en', 'es'])('draws a host banner above the Issues tabs in %s', (locale) => {
    const html = draw(byKey('studio-host-issues-top'), locale);
    const place = html.indexOf('data-studio-place="issues.top"');
    expect(place).toBeGreaterThan(-1);
    expect(place).toBeLessThan(html.indexOf('role="tablist"'));
    expect(html).toContain(
      locale === 'en'
        ? 'Three reports from your host came in today.'
        : 'Hoy llegaron tres informes de tu anfitrión.',
    );
  });

  it('draws the phone scene with the narrow layout and the host section', () => {
    const html = draw(byKey('studio-host-setup-phone'));
    expect(html).toContain('data-layout="narrow"');
    expect(html).toContain('data-studio-place="setup.end"');
  });

  it('draws Setup without any wrapper when the host registered nothing', () => {
    const none = draw(byKey('studio-host-setup-none'));
    expect(none).not.toContain('data-studio-place="setup.end"');
    expect(none).not.toContain('Billing');
    expect(none).not.toContain('data-host-part');
    expect(none).not.toBe(draw(byKey('studio-host-setup-end')));
    expect(none).not.toBe(draw(byKey('studio-host-issues-top')));
  });
});
