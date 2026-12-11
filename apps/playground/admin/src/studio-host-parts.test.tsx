import { AGENT_TABLE } from '@buffcore/contracts/workbench';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StudioLook } from '../../../../packages/admin-shell/src/components/look.ts';
import { adminCatalog } from '../../../../packages/admin-shell/src/i18n/index.ts';
import { HostPartFailed } from '../../../../packages/admin-shell/src/workbench/app/host-parts.tsx';
import { studioCatalog } from '../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import {
  dataWords,
  hardCodedText,
} from '../../../../packages/cli/src/commands/prototype/checks.ts';
import { studioHostPartsScenes } from '../../prototype/studio-host-parts.ts';
import { StudioHostParts } from '../../prototype/studio-host-parts-view.tsx';

type Scene = (typeof studioHostPartsScenes)[number];
function draw(scene: Scene, locale = 'en') {
  const props = JSON.parse(JSON.stringify(scene.props)) as Scene['props'];
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true });
  return renderToStaticMarkup(
    <I18nProvider translator={translator}>
      <StudioHostParts {...props} />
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

// The agent table's names and makers are data too: "Add an agent" lists them, never translated.
const agents = AGENT_TABLE.flatMap((row) => [row.name, row.by]);

describe('H14 host part drawings', () => {
  it.each(studioHostPartsScenes)('$key carries its sample words in props', (scene) => {
    const visible = texts(draw(scene, 'en-XA'));
    expect(hardCodedText(visible, dataWords({ props: scene.props, agents }))).toEqual([]);
    expect(hardCodedText(visible, dataWords({ state: scene.props.state }))).not.toEqual([]);
  });

  it.each(['en', 'es'])('draws the three parts and a localized usage meter in %s', (locale) => {
    const html = draw(studioHostPartsScenes[0] as Scene, locale);
    for (const place of ['top.end', 'agents.end', 'top.below']) {
      expect(html).toContain(`data-studio-place="${place}"`);
    }
    expect(html).toContain('role="meter"');
    expect(html).toContain('aria-valuenow="2.5"');
    expect(html).toContain(
      locale === 'en' ? 'Hours remaining: 2.5 of 10' : 'Horas restantes: 2,5 de 10',
    );
    expect(html).toContain(locale === 'en' ? 'Machine ready' : 'Máquina lista');
    expect(html).toContain(locale === 'en' ? 'Agent connection' : 'Conexión del agente');
  });

  it('draws the unchanged studio without any part wrappers or meter', () => {
    const html = draw(studioHostPartsScenes[1] as Scene);
    expect(html).not.toContain('data-studio-place');
    expect(html).not.toContain('role="meter"');
    expect(html).toContain('Who does what');
  });

  it.each(['en', 'es'])(
    'names the failed part and keeps the studio and sibling parts in %s',
    (locale) => {
      const html = draw(studioHostPartsScenes[3] as Scene, locale);
      expect(html).toContain(
        locale === 'en'
          ? 'Agent connection could not load. You can keep using the studio.'
          : 'No se pudo cargar Conexión del agente. Puedes seguir usando el estudio.',
      );
      expect(html).toContain('data-studio-place="top.end"');
      expect(html).toContain('role="meter"');
      expect(html).toContain(locale === 'en' ? 'Who does what' : 'Quién hace qué');
      expect(html).toContain('<nav');
      expect(html).not.toContain('role="alert"');
      const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale });
      // The notice draws in the studio's look, as inside the studio's frame.
      const shipped = renderToStaticMarkup(
        <I18nProvider translator={translator}>
          <StudioLook value={{ narrow: false }}>
            <HostPartFailed name={locale === 'en' ? 'Agent connection' : 'Conexión del agente'} />
          </StudioLook>
        </I18nProvider>,
      );
      expect(html).toContain(shipped);
      expect(html).not.toContain(
        locale === 'en'
          ? 'Connect your agent through your host, then choose its work here.'
          : 'Conecta tu agente a través de tu anfitrión y elige aquí su trabajo.',
      );
    },
  );

  it('saves the agents slot as a phone scene with the phone regions', () => {
    const scene = studioHostPartsScenes[5] as Scene;
    expect(scene.frame).toBe('phone');
    const html = draw(scene);
    expect(html).toContain('data-layout="narrow"');
    expect(html).toContain('data-studio-place="agents.end"');
    expect(html).not.toContain('data-studio-place="top.end"');
    expect(html).not.toContain('data-studio-place="top.below"');
    expect(html).toContain('Agent connection');
    expect(html).toContain('role="tablist"');
  });
});

it('draws loading in its place without hiding the neighboring parts', () => {
  const html = draw(studioHostPartsScenes[2] as Scene);
  expect(html).toContain('Loading');
  expect(html).toContain('Machine ready');
  expect(html).toContain('role="meter"');
});
it('keeps the limited viewer explicit and the host parts visible', () => {
  const scene = studioHostPartsScenes[4] as Scene;
  expect(scene.props.viewer).toEqual({
    name: 'Example reviewer',
    role: 'reviewer',
    rights: ['comment'],
  });
  const html = draw(scene);
  expect(html).toContain('Machine ready');
  expect(html).toContain('Agent connection');
});
