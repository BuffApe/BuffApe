// The step's "Your turn" card in Chromium, in each state the drawing shows (ask, reply, look,
// fixing, choices, done), at 1440 and 390, light and dark: no overflow, 44 px targets. Set
// ONE_CARD_SHOTS_DIR to keep the pictures.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { toCss } from '@buffcore/tokens';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { launchBrowser } from '../../../../../../cli/src/commands/prototype/browser.ts';
import { StudioLook } from '../../../../components/look.ts';
import { adminCatalog } from '../../../../i18n/index.ts';
import { theme } from '../../../theme.ts';
import { NARROW_BELOW } from '../../frame/layout.ts';
import { studioCatalog } from '../../i18n/index.ts';
import { OneCard, type OneCardProps } from './OneCard.tsx';
import { ReplyBox } from './ReplyBox.tsx';
import { TurnCard } from './TurnCard.tsx';

const agent = 'Claude Code';
const base: OneCardProps = { step: 'brief', agent, n: 1, total: 1, onNext: () => {} };
const findings = [
  { id: 'f-0', text: 'Say who pays: the team owner, not each member.' },
  { id: 'f-1', text: 'Name the one job a new member does first.' },
  { id: 'f-2', text: 'Drop "Exports" from Must do: nothing asks for it yet.' },
];
const states: Record<string, (t: (key: string) => string) => ReactNode> = {
  ask: () => (
    <OneCard
      {...base}
      total={4}
      item={{
        kind: 'ask',
        key: 'turn-1',
        at: 0,
        questions: [
          { question: 'Who pays for a team of five?', recommend: 'The team owner' },
          { question: 'Phones, or the web first?', recommend: 'Both' },
        ],
      }}
      onAnswer={() => {}}
    />
  ),
  reply: (t) => (
    <TurnCard n={1} total={4}>
      <h2 style={{ margin: 0 }}>Who pays for a team of five?</h2>
      <ReplyBox
        agent={agent}
        start="Each member pays for themselves."
        label={t('studio.one.reply.label')}
        send={t('studio.one.reply.send')}
        onSend={() => {}}
        onCancel={() => {}}
      />
    </TurnCard>
  ),
  look: () => (
    <OneCard
      {...base}
      n={2}
      total={4}
      item={{ kind: 'look', key: 'look', findings }}
      onFix={() => {}}
      onSkip={() => {}}
      done={[{ key: 'a', kind: 'answered', count: 2 }]}
    />
  ),
  fixing: () => (
    <OneCard
      {...base}
      n={3}
      total={4}
      working={{ kind: 'fix', items: findings.map((f) => f.text), seconds: 18 }}
      next={[{ id: 'q', kind: 'reply', count: 1, text: 'Keep the free plan for teams of two.' }]}
      item={{ kind: 'choices', key: 'c', items: ['A teal brand', 'Email sign-in codes'] }}
      onCancel={() => {}}
      done={[{ key: 'a', kind: 'answered', count: 2 }]}
    />
  ),
  choices: () => (
    <OneCard
      {...base}
      n={3}
      total={4}
      item={{
        kind: 'choices',
        key: 'c',
        items: ['A teal brand', 'Email sign-in codes', 'Teams of up to 20', 'Monthly billing'],
      }}
      onKeep={() => {}}
      onReply={() => {}}
      done={[
        { key: 'a', kind: 'answered', count: 2 },
        { key: 'b', kind: 'fixed', count: 3, seconds: 34 },
      ]}
    />
  ),
  done: () => (
    <OneCard
      {...base}
      n={4}
      total={4}
      item={{ kind: 'step' }}
      onReply={() => {}}
      done={[
        { key: 'a', kind: 'answered', count: 2 },
        { key: 'b', kind: 'fixed', count: 3, seconds: 34 },
        { key: 'c', kind: 'kept', count: 4 },
      ]}
      onAgain={() => {}}
    />
  ),
};

it('draws every state of the card without overflow and with 44 px targets', async () => {
  const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });
  const t = (key: string) => translator.t('en', key);
  const folder = process.env.ONE_CARD_SHOTS_DIR;
  if (folder) mkdirSync(folder, { recursive: true });
  const browser = await launchBrowser();
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      for (const mode of ['light', 'dark'])
        for (const [name, draw] of Object.entries(states)) {
          const markup = renderToStaticMarkup(
            <I18nProvider translator={translator}>
              {/* As the studio's frame does: narrow below its breakpoint. */}
              <StudioLook value={{ narrow: width < NARROW_BELOW }}>
                <main style={{ padding: 'var(--space-4)', maxInlineSize: '46rem' }}>{draw(t)}</main>
              </StudioLook>
            </I18nProvider>,
          );
          await page.setContent(
            `<!doctype html><html lang="en" data-mode="${mode}"><head><style>${toCss(theme)} body { margin: 0; background: var(--surface-page); color: var(--text-body); font-family: var(--font-body); } * { box-sizing: border-box; }</style></head><body>${markup}</body></html>`,
          );
          const where = `${name} ${width} ${mode}`;
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow, where).toBeLessThanOrEqual(0);
          const small = await page.locator('button:visible, a:visible').evaluateAll((els) =>
            els
              .map((el) => el.getBoundingClientRect())
              .filter((r) => r.height < 44 || r.width < 44)
              .map((r) => `${r.width}x${r.height}`),
          );
          expect(small, where).toEqual([]);
          if (folder)
            await page.screenshot({
              path: join(folder, `${name}-${width}-${mode}.png`),
              fullPage: true,
            });
        }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
