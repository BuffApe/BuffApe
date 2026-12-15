import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { adminCatalog } from '../../../../packages/admin-shell/src/i18n/index.ts';
import { studioCatalog } from '../../../../packages/admin-shell/src/workbench/studio/i18n/index.ts';
import {
  dataWords,
  hardCodedText,
} from '../../../../packages/cli/src/commands/prototype/checks.ts';
import { studioDesignScenes } from '../../prototype/studio-design.ts';
import { designData } from '../../prototype/studio-design-data.ts';
import { StudioDesign } from '../../prototype/studio-design-view.tsx';

function texts(html: string): string[] {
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

const draw = (props: Parameters<typeof StudioDesign>[0], locale = 'en') =>
  renderToStaticMarkup(
    <I18nProvider
      translator={createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true })}
    >
      <StudioDesign {...props} />
    </I18nProvider>,
  );

describe('the built D2 Brand and Prototype scenes', () => {
  it.each(studioDesignScenes)('$key carries every visible sample word in props', (scene) => {
    const props = JSON.parse(JSON.stringify(scene.props)) as typeof scene.props;
    const visible = texts(draw(props, 'en-XA'));
    expect(hardCodedText(visible, dataWords(props))).toEqual([]);
    expect(hardCodedText(visible, dataWords({ state: props.state }))).not.toEqual([]);
    expect(props.talk.length).toBeGreaterThan(0);
    expect(props.talk.some((message) => message.from === 'system')).toBe(false);
  });

  it('shows the approval, signed direction and commit without an obsolete Approve action', () => {
    const props = designData('brand-approved');
    const html = draw(props);
    expect(texts(html)).toContain('Approved by Ana Ruiz');
    expect(html).toContain('5d21c07');
    expect(html).toContain(props.approval?.direction);
    expect(texts(html)).not.toContain('Approve the brand');
    expect(texts(html)).toContain('Write the journeys');
  });

  it('explains the version gate and names the files Record version saves', () => {
    // Brand has no Save gate: its Approve saves the files, which wait in Details.
    const brand = texts(draw(designData('brand-waits')));
    expect(brand).not.toContain('Save this step first');
    expect(brand).toContain('Details');
    const props = designData('proto-record');
    const visible = texts(draw(props));
    expect(visible).toContain('Record a version first');
    expect(visible).toContain('Saves 3 files first');
    for (const file of props.view?.record?.files ?? []) expect(visible).toContain(file);
    expect(visible).toContain('No recorded version selected');
    expect(visible.join(' ')).not.toMatch(/Playing\s*,/);
  });

  it.each(['en', 'es'])(
    'keeps the toolbar above the journey columns with marks below (%s)',
    (locale) => {
      const html = draw(designData('proto-toolbar'), locale);
      const toolbar = html.indexOf('data-canvas-controls');
      const marks = html.indexOf('role="switch"', toolbar);
      const journey = html.indexOf(locale === 'es' ? 'Recorrido' : 'Journey', toolbar);
      expect(toolbar).toBeGreaterThan(0);
      expect(marks).toBeGreaterThan(toolbar);
      expect(journey).toBeGreaterThan(marks);
    },
  );

  it('contains the Prototype page in the viewport and scrolls its own page column', () => {
    const html = draw(designData('proto-toolbar'));
    expect(html).toMatch(
      /data-layout="wide"(?: [a-z-]+="[^"]*")* style="[^"]*max-height:100dvh;min-height:0;overflow:hidden/,
    );
    expect(html).toMatch(/id="studio-page" style="[^"]*min-height:0;[^"]*overflow:auto/);
    expect(html).toContain('grid-template-rows:auto minmax(0, 1fr)');
  });
});
