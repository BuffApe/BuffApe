// An AI approval reads plainly as one (S4), unlike a person's, and a person can reopen it.
import { createI18n } from '@buffcore/i18n';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { ApprovalRecord } from './ProtoCompare.tsx';

afterEach(cleanup);
const ai = { model: 'sonnet-5.5', reason: 'Every check passed.' };
const proto = (extra: object) => ({
  ...studioSample.proto,
  approved: { ...studioSample.proto.approved, ...extra },
});

describe.each(['en', 'es'])('%s', (locale) => {
  const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
  const show = (extra: object, onReopen?: () => void) =>
    render(
      <LoopLocale locale={locale}>
        <ApprovalRecord proto={proto(extra)} version="v2" onReopen={onReopen} />
      </LoopLocale>,
    );

  it('marks an AI approval with its model and reason, and Reopen calls the route', () => {
    const reopen = vi.fn();
    show({ agent: 'claude', ai }, reopen);
    expect(screen.getByText(t('studio.loop.proto.aiApproval'))).toBeTruthy();
    expect(
      screen.getByText(t('studio.loop.proto.rec.ai', { model: 'sonnet-5.5', reason: ai.reason })),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t('studio.loop.proto.reopen') }));
    expect(reopen).toHaveBeenCalledOnce();
  });

  it("shows a person's approval without the AI mark or Reopen", () => {
    show({}, vi.fn());
    expect(screen.queryByText(t('studio.loop.proto.aiApproval'))).toBeNull();
    expect(screen.queryByRole('button', { name: t('studio.loop.proto.reopen') })).toBeNull();
  });
});
