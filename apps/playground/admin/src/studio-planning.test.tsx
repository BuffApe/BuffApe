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
import { studioPlanningScenes } from '../../prototype/studio-planning.ts';
import { StudioPlanning } from '../../prototype/studio-planning-view.tsx';

function visibleTexts(html: string): string[] {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/<(code|pre)\b[^>]*\btranslate="no"[^>]*>[\s\S]*?<\/\1>/g, '')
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

describe('D2 planning scenes expose every visible sample word', () => {
  it.each(studioPlanningScenes)(
    '$key passes the pseudo-language data check without a browser',
    (scene) => {
      const props = JSON.parse(JSON.stringify(scene.props)) as typeof scene.props;
      const translator = createI18n({
        catalogs: [adminCatalog, studioCatalog],
        locale: 'en-XA',
        pseudo: true,
      });
      const html = renderToStaticMarkup(
        <I18nProvider translator={translator}>
          <StudioPlanning {...props} />
        </I18nProvider>,
      );
      const texts = visibleTexts(html);
      expect(hardCodedText(texts, dataWords(props))).toEqual([]);
      expect(hardCodedText(texts, dataWords({ state: props.state }))).not.toEqual([]);
    },
  );
});
it('preserves the approved writing-plan files, empty plan and conversation', () => {
  const props = studioPlanningScenes.find((scene) => scene.props.state === 'writing-plan')?.props;
  expect(props?.save?.files).toEqual(['plan/roadmap.md']);
  expect(props?.sample.milestones).toEqual([]);
  expect(props?.sample.extensions).toEqual([]);
  expect(props?.talk).toEqual([
    { from: 'you', text: 'Looks right. Make the plan' },
    { from: 'agent', text: 'On it.', busy: true },
  ]);
});
it('preserves D2 conversations on the Brief and Plan reading and saving scenes', () => {
  for (const state of ['save-brief', 'brief-answer', 'save-plan', 'plan-change']) {
    const props = studioPlanningScenes.find((scene) => scene.props.state === state)?.props;
    expect(props?.talk.length).toBeGreaterThan(0);
    expect(props?.talk.some((message) => message.from === 'system')).toBe(false);
  }
});
