// @vitest-environment jsdom
import { AGENT_TABLE } from '@buffcore/contracts/workbench';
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
import { studioCommunityScenes } from '../../prototype/studio-community.ts';
import type { StudioCommunityProps } from '../../prototype/studio-community-data.ts';
import { StudioCommunity } from '../../prototype/studio-community-view.tsx';

function draw(props: StudioCommunityProps, locale = 'en') {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true });
  return renderToStaticMarkup(
    <I18nProvider translator={translator}>
      <StudioCommunity {...props} />
    </I18nProvider>,
  );
}

function texts(html: string) {
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/<[^>]*>/g, '\n')
    .split('\n')
    .map((text) =>
      text
        .replace(/&#x27;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .trim(),
    )
    .filter(Boolean);
}

const agents = AGENT_TABLE.flatMap((row) => [row.name, row.by]);
const props = (scene: (typeof studioCommunityScenes)[number]) =>
  scene.props as unknown as StudioCommunityProps;

describe('C1 community loop drawings', () => {
  it('draws every piece at both widths', () => {
    expect(studioCommunityScenes).toHaveLength(44);
    expect(new Set(studioCommunityScenes.map((scene) => scene.group))).toEqual(
      new Set(['Studio community']),
    );
  });

  it.each(studioCommunityScenes)('$key carries its words in the catalog or its props', (scene) => {
    const visible = texts(draw(props(scene), 'en-XA'));
    const allowed = new Set([...dataWords({ props: scene.props, agents }), ...intlWords()]);
    expect(hardCodedText(visible, allowed)).toEqual([]);
  });

  it('names the product from its props, never a fixed name', () => {
    const scene = studioCommunityScenes.find((s) => s.key === 'studio-community-news-many');
    const html = draw({ ...props(scene as never), name: 'Other Kit' });
    expect(html).toContain('Other Kit 0.8.53 is out.');
    expect(html).toContain('and 4 more');
  });

  it('reads in Spanish', () => {
    const scene = studioCommunityScenes.find((s) => s.key === 'studio-community-usage-ask');
    expect(draw(props(scene as never), 'es')).toContain('Compartir el uso');
  });
});
