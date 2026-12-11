import { createI18n } from '@buffcore/i18n';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../i18n/index.ts';
import { studioCatalog } from '../studio/i18n/index.ts';
import { studioActions } from './actions.ts';
import { freshActions } from './fresh.ts';
import { ServedAgents } from './ServedAgents.tsx';
import { studioPost } from './studio-post.ts';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';

afterEach(cleanup);
const t = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' }).forLocale('en');
const busy = 'Another save is running. Wait for it to finish.';

it('the fresh look’s switch says Saving…, takes no second press, and says a refusal, never Saved', async () => {
  const answers: ((said: true | string) => void)[] = [];
  const setting = vi.fn(
    (_on: boolean) => new Promise<true | string>((resolve) => answers.push(resolve)),
  );
  const actions = studioActions(vi.fn(async () => undefined));
  actions.fresh = { read: vi.fn(), answers: vi.fn(), again: vi.fn(), setting };
  render(
    <LoopLocale>
      <ServedAgents state={loopFacts()} actions={actions} />
    </LoopLocale>,
  );
  const toggle = () => screen.getByRole('switch', { name: t('studio.fresh.setting.label') });
  expect(toggle().getAttribute('aria-checked')).toBe('true');
  fireEvent.click(toggle());
  expect(toggle().getAttribute('aria-checked')).toBe('false');
  expect(toggle().getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByText(t('studio.fresh.setting.saving'))).toBeTruthy();
  fireEvent.click(toggle());
  expect(setting).toHaveBeenCalledOnce();
  // Refused as busy: the switch goes back to what is saved, and says why.
  await act(async () => answers[0]?.(busy));
  expect(screen.getByText(busy)).toBeTruthy();
  expect(screen.queryByText(t('studio.fresh.setting.saving'))).toBeNull();
  expect(toggle().getAttribute('aria-checked')).toBe('true');
  expect(toggle().getAttribute('aria-disabled')).toBeNull();
  // Pressed again, it goes.
  fireEvent.click(toggle());
  expect(setting).toHaveBeenLastCalledWith(false);
  expect(screen.queryByText(busy)).toBeNull();
  await act(async () => answers[1]?.(true));
  expect(screen.queryByText(t('studio.fresh.setting.saving'))).toBeNull();
  expect(screen.queryByText(t('studio.fresh.setting.refused'))).toBeNull();
});

it('a busy answer to the switch’s save comes back as its sentence, with no page-wide notice', async () => {
  const fetch = vi.fn(async () => Response.json({ ok: false, error: busy }, { status: 409 }));
  const setDetail = vi.fn();
  const setTrouble = vi.fn();
  const post = studioPost(
    fetch as typeof globalThis.fetch,
    {},
    vi.fn(),
    setDetail,
    setTrouble,
    '',
    'no answer yet',
  );
  expect(await freshActions(fetch as typeof globalThis.fetch, {}, post).setting(false)).toBe(busy);
  expect(setDetail).not.toHaveBeenCalled();
  expect(setTrouble).not.toHaveBeenCalled();
});
