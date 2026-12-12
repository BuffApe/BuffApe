import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { adminCatalog } from '../../../../packages/admin-shell/src/i18n/index.ts';
import { studioCatalog } from '../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import {
  dataWords,
  hardCodedText,
  intlWords,
} from '../../../../packages/cli/src/commands/prototype/checks.ts';
import { studioHostMoreScenes } from '../../prototype/studio-host-more.ts';
import type { StudioHostMoreProps } from '../../prototype/studio-host-more-data.ts';
import { StudioHostMore } from '../../prototype/studio-host-more-view.tsx';

type Scene = (typeof studioHostMoreScenes)[number];
const propsOf = (scene: Scene) => JSON.parse(JSON.stringify(scene.props)) as StudioHostMoreProps;
const byKey = (key: string) => studioHostMoreScenes.find((scene) => scene.key === key) as Scene;
function draw(scene: Scene, locale = 'en') {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true });
  return renderToStaticMarkup(
    <I18nProvider translator={translator}>
      <StudioHostMore {...propsOf(scene)} />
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

describe('the new host places, drawn', () => {
  it('has each moment wide and on a phone, the studio’s own theme wide only', () => {
    expect(studioHostMoreScenes.map((scene) => scene.key)).toEqual([
      ...['rail', 'side', 'release', 'server', 'theme-host'].flatMap((moment) => [
        `studio-host-${moment}`,
        `studio-host-${moment}-phone`,
      ]),
      'studio-host-theme-default',
    ]);
    expect(byKey('studio-host-side-phone').frame).toBe('phone');
  });

  it.each(studioHostMoreScenes)('$key carries its sample words in props', (scene) => {
    const visible = texts(draw(scene, 'en-XA'));
    // The release and server pages name the commands each line comes from, as the studio draws them.
    const commands = [
      'ape deploy ape check ape check public ape migrate check ape prototype snapshot GET /health',
      'ssh notes-prod sudo docker compose logs ssh notes-staging sudo docker compose logs',
    ];
    const shown = new Set([...intlWords(), ...dataWords(commands)]);
    const allowed = (data: unknown) => new Set([...dataWords(data), ...shown]);
    expect(hardCodedText(visible, allowed(scene.props))).toEqual([]);
  });

  it.each(['en', 'es'])('draws the host rail rows and its open page in %s', (locale) => {
    const html = draw(byKey('studio-host-rail'), locale);
    expect(html).toContain('data-host-rail');
    expect(html).toContain('Harbor Studio');
    expect(html).toContain(locale === 'en' ? 'People who can open this studio.' : 'Equipo');
    // The open entry is the current rail row.
    expect(html).toMatch(/aria-current="page" aria-label="Team"/);
  });

  // Three full scenes in one test: about 2 s each on a shared CI runner.
  it('draws each module from the subject its place passes', { timeout: 20_000 }, () => {
    expect(draw(byKey('studio-host-side'))).toContain('C-003 v5: two reviewers');
    expect(draw(byKey('studio-host-release'))).toContain('1.0 goes to your team');
    const server = draw(byKey('studio-host-server'));
    expect(server.match(/backed up 2 hours ago/g)?.length).toBe(
      propsOf(byKey('studio-host-server')).later.servers.length,
    );
  });

  it('draws the host theme over the studio only in the host theme moment', () => {
    expect(draw(byKey('studio-host-theme-host'))).toContain('data-host-theme');
    expect(draw(byKey('studio-host-theme-default'))).not.toContain('data-host-theme');
  });
});
