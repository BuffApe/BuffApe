import { createI18n } from '@buffcore/i18n';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { studioCatalog } from '../i18n/index.ts';
import type { PrototypeAppProps } from './PrototypeApp.tsx';
import { PrototypePage } from './PrototypePage.tsx';
import type { PrototypeSnapshotProps } from './PrototypeSnapshot.tsx';
import type { ProtoView } from './protoView.ts';

const source = { change: 'C-001', checkout: 'sample', commit: 'a'.repeat(40), dirty: false };
const home = { running: true, source: 'missing' as const, product: 'Notes' };
const base: ProtoView = { version: '', live: true, focus: 'patient', data: 'full', step: 0 };
describe.each(['en', 'es'])(
  '%s review controls remain independent of the current app',
  (locale) => {
    const t = createI18n({ catalogs: [studioCatalog], locale }).forLocale(locale);
    it('without a snapshot or recorded version, controls are disabled with the specified reasons', () => {
      const record = vi.fn();
      const approve = vi.fn();
      render(
        <LoopLocale locale={locale}>
          <PrototypePage
            home={home}
            sample={{ ...studioSample, proto: { ...studioSample.proto, versions: [] } }}
            view={base}
            onRecord={record}
            onApprove={approve}
            onCompare={vi.fn()}
          />
        </LoopLocale>,
      );
      const button = screen.getByRole('button', { name: t('studio.loop.proto.recordVersion') });
      expect(button).toHaveProperty('disabled', true);
      fireEvent.click(button);
      expect(record).not.toHaveBeenCalled();
      expect(screen.getByText(t('studio.prototype.why.record'))).toBeTruthy();
      expect(screen.getByText(t('studio.prototype.why.approve'))).toBeTruthy();
      expect(approve).not.toHaveBeenCalled();
      expect(screen.getByText(t('studio.prototype.why.compare'))).toBeTruthy();
    });
    it('one version cannot compare, and missing approval rights never enable approval', () => {
      const compare = vi.fn();
      const approve = vi.fn();
      render(
        <LoopLocale locale={locale}>
          <PrototypePage
            home={home}
            sample={{
              ...studioSample,
              proto: { ...studioSample.proto, versions: studioSample.proto.versions.slice(0, 1) },
            }}
            view={{ ...base, version: 'v1', needsRight: 'approve' }}
            onApprove={approve}
            onCompare={compare}
          />
        </LoopLocale>,
      );
      const button = screen.getByRole('button', { name: t('studio.loop.proto.compare') });
      expect(button).toHaveProperty('disabled', true);
      fireEvent.click(button);
      expect(compare).not.toHaveBeenCalled();
      expect(screen.getByText(t('studio.prototype.why.right'))).toBeTruthy();
      expect(approve).not.toHaveBeenCalled();
    });
    it('does not show a new approval refusal when the selected version was already approved', () => {
      render(
        <LoopLocale locale={locale}>
          <PrototypePage
            home={home}
            sample={studioSample}
            view={{
              ...base,
              version: 'v1',
              approved: true,
              approvedVersion: 'v1',
              needsRight: 'approve',
            }}
          />
        </LoopLocale>,
      );
      expect(screen.queryByText(t('studio.prototype.why.right'))).toBeNull();
    });
    const older = (latest: string, approved: string) =>
      t('studio.prototype.why.older', { latest, approved });
    it.each([
      ['an earlier version is approved and the newest waits', 'v3', 'v1'],
      ['the newest version is approved', 'v3', 'v3'],
    ])('an older version is history in every state: %s', (_state, latest, approved) => {
      const words = older(latest, approved);
      expect(words).toBe(
        locale === 'en'
          ? `This is an older version, kept as history. The newest version is ${latest}; the approved version is ${approved}.`
          : `Esta es una versión anterior, guardada como historial. La versión más reciente es ${latest}; la versión aprobada es ${approved}.`,
      );
      render(
        <LoopLocale locale={locale}>
          <PrototypePage
            home={home}
            sample={studioSample}
            view={{ ...base, version: 'v2', newest: false, latest, approvedVersion: approved }}
            onApprove={vi.fn()}
          />
        </LoopLocale>,
      );
      expect(screen.getByText(words)).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: t('studio.loop.proto.approve', { version: 'v2' }) }),
      ).toBeNull();
      expect(document.body.textContent).not.toMatch(
        /select it to approve|selecciónala para aprobar/i,
      );
    });
    it.each([false, true])(
      'an older version says it is history while the newest waits for signatures (window closed: %s)',
      (closed) => {
        const waiting = { version: 'v3', count: 1, ...(closed ? { closed } : {}) };
        render(
          <LoopLocale locale={locale}>
            <PrototypePage
              home={home}
              sample={studioSample}
              view={{
                ...base,
                version: 'v2',
                newest: false,
                latest: 'v3',
                approvedVersion: 'v1',
                waiting,
              }}
              onApprove={vi.fn()}
            />
          </LoopLocale>,
        );
        expect(screen.getByText(older('v3', 'v1'))).toBeTruthy();
        expect(
          screen.queryByRole('button', { name: t('studio.loop.proto.approve', { version: 'v2' }) }),
        ).toBeNull();
        expect(
          screen.queryByText(t('studio.prototype.closed', { version: 'v3', approved: 'v1' })),
        ).toBeNull();
      },
    );
    it.each([
      ['a single version, nothing approved', { version: 'v1', newest: true, latest: 'v1' }],
      ['an older version, nothing approved', { version: 'v1', newest: false, latest: 'v2' }],
      [
        'the approved version itself',
        { version: 'v1', newest: false, latest: 'v2', approved: true, approvedVersion: 'v1' },
      ],
    ])('says nothing about an older version for %s', (_state, fields) => {
      render(
        <LoopLocale locale={locale}>
          <PrototypePage home={home} sample={studioSample} view={{ ...base, ...fields }} />
        </LoopLocale>,
      );
      expect(document.body.textContent).not.toMatch(/older version|versión anterior/i);
    });
    it('offers Approve for the newest version when an earlier one is approved, and says why for an older one', () => {
      const approve = vi.fn();
      const earlier = { ...base, approvedVersion: 'v1', latest: 'v3' };
      const view = (v: ProtoView) => (
        <LoopLocale locale={locale}>
          <PrototypePage home={home} sample={studioSample} view={v} onApprove={approve} />
        </LoopLocale>
      );
      const newest = render(view({ ...earlier, version: 'v3', newest: true }));
      fireEvent.click(
        screen.getByRole('button', { name: t('studio.loop.proto.approve', { version: 'v3' }) }),
      );
      expect(approve).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(older('v3', 'v1'))).toBeNull();
      newest.unmount();
      render(view({ ...earlier, version: 'v2', newest: false }));
      expect(
        screen.queryByRole('button', { name: t('studio.loop.proto.approve', { version: 'v2' }) }),
      ).toBeNull();
      expect(screen.getByText(older('v3', 'v1'))).toBeTruthy();
    });
    it.each([1, 2])(
      'says plainly that the newest version waits for %i more signatures while the earlier stays approved',
      (count) => {
        const view = { ...base, approvedVersion: 'v1', version: 'v3', newest: true };
        const words = t('studio.prototype.waiting', { version: 'v3', count, approved: 'v1' });
        expect(words).toBe(
          locale === 'en'
            ? `v3 waits for ${count} more ${count === 1 ? 'signature' : 'signatures'}; v1 stays approved.`
            : `v3 espera ${count} ${count === 1 ? 'firma' : 'firmas'} más; v1 sigue aprobada.`,
        );
        const shown = render(
          <LoopLocale locale={locale}>
            <PrototypePage
              home={home}
              sample={studioSample}
              view={{ ...view, waiting: { version: 'v3', count } }}
            />
          </LoopLocale>,
        );
        expect(screen.getByText(words)).toBeTruthy();
        shown.unmount();
        // No partial round: no waiting words.
        render(
          <LoopLocale locale={locale}>
            <PrototypePage home={home} sample={studioSample} view={view} />
          </LoopLocale>,
        );
        expect(screen.queryByText(words)).toBeNull();
      },
    );
    it.each([true, false])(
      'once the signing window closed, says so and shows no Approve (home: %s)',
      (withHome) => {
        const words = t('studio.prototype.closed', { version: 'v3', approved: 'v1' });
        expect(words).toBe(
          locale === 'en'
            ? 'The signing window for v3 has closed; v1 stays approved.'
            : 'El plazo para firmar v3 se cerró; v1 sigue aprobada.',
        );
        const view: ProtoView = {
          ...base,
          approvedVersion: 'v1',
          version: 'v3',
          newest: true,
          waiting: { version: 'v3', count: 1, closed: true },
        };
        render(
          <LoopLocale locale={locale}>
            <PrototypePage
              {...(withHome ? { home } : {})}
              sample={studioSample}
              view={view}
              onApprove={vi.fn()}
            />
          </LoopLocale>,
        );
        expect(screen.getByText(words)).toBeTruthy();
        expect(
          screen.queryByRole('button', { name: t('studio.loop.proto.approve', { version: 'v3' }) }),
        ).toBeNull();
        expect(
          screen.queryByText(
            t('studio.prototype.waiting', { version: 'v3', count: 1, approved: 'v1' }),
          ),
        ).toBeNull();
      },
    );
    it('missing homes disable snapshot and stale server proof disables recording without losing its reason', () => {
      const start = vi.fn();
      const record = vi.fn();
      const snapshot: PrototypeSnapshotProps = {
        reply: {
          status: 'passed',
          source,
          proof: { ...source, commit: 'b'.repeat(40) },
          recordable: false,
        },
        pending: false,
        record: { why: 'The saved source changed.' },
        onSave: vi.fn(),
        onStart: start,
        onStop: vi.fn(),
        onRecord: record,
      };
      render(
        <LoopLocale locale={locale}>
          <PrototypePage home={home} sample={studioSample} view={base} snapshot={snapshot} />
        </LoopLocale>,
      );
      const take = screen.getByRole('button', { name: t('studio.loop.snapshot.take') });
      expect(take).toHaveProperty('disabled', true);
      fireEvent.click(take);
      expect(start).not.toHaveBeenCalled();
      expect(screen.getByText(t('studio.prototype.why.snapshot'))).toBeTruthy();
      const button = screen.getByRole('button', { name: t('studio.loop.proto.recordVersion') });
      expect(button).toHaveProperty('disabled', true);
      fireEvent.click(button);
      expect(record).not.toHaveBeenCalled();
      expect(screen.getByText('The saved source changed.')).toBeTruthy();
    });
  },
);

const t = createI18n({ catalogs: [studioCatalog], locale: 'en' }).forLocale('en');
const present = {
  running: true,
  url: 'https://app.example.test',
  source: 'present' as const,
  product: 'Notes',
};
const idle = (start: () => void): PrototypeSnapshotProps => ({
  reply: { status: 'idle', source },
  pending: false,
  record: {},
  onSave: vi.fn(),
  onStart: start,
  onStop: vi.fn(),
  onRecord: vi.fn(),
});
describe('Take snapshot does not wait for the preview handshake (42c)', () => {
  afterEach(() => vi.useRealTimers());
  const mount = (patch: Partial<PrototypeAppProps>, start: () => void) =>
    render(
      <LoopLocale locale="en">
        <PrototypePage
          home={{ ...present, ...patch }}
          sample={studioSample}
          view={base}
          snapshot={idle(start)}
        />
      </LoopLocale>,
    );
  const take = () => screen.getByRole('button', { name: 'Take snapshot' });
  it('is clickable while the preview has not answered, and after its handshake times out', () => {
    vi.useFakeTimers();
    const start = vi.fn();
    mount({}, start);
    expect(take()).toHaveProperty('disabled', false);
    act(() => vi.advanceTimersByTime(11_001));
    expect(screen.getByText('The app did not load here')).toBeTruthy();
    expect(take()).toHaveProperty('disabled', false);
    expect(screen.queryByText(t('studio.prototype.why.snapshot'))).toBeNull();
    fireEvent.click(take());
    expect(start).toHaveBeenCalledOnce();
  });
  it('follows the kept answer, not the last probe, when the server sends one', () => {
    const start = vi.fn();
    const shown = mount({ running: false, snapshotReady: true }, start);
    expect(take()).toHaveProperty('disabled', false);
    shown.unmount();
    mount({ running: true, snapshotReady: false }, start);
    expect(take()).toHaveProperty('disabled', true);
  });
  it.each(['failed', 'loading'] as const)('is clickable when the home read is %s', (source) => {
    const start = vi.fn();
    mount({ source }, start);
    fireEvent.click(take());
    expect(start).toHaveBeenCalledOnce();
  });
  it.each([
    [{ running: false }, 'stopped'],
    [{ source: 'missing' as const }, 'missing'],
  ] as [Partial<PrototypeAppProps>, string][])(
    'stays held when the app is known to be absent: %j',
    (patch) => {
      mount(patch, vi.fn());
      expect(take()).toHaveProperty('disabled', true);
      expect(screen.getByText(t('studio.prototype.why.snapshot'))).toBeTruthy();
    },
  );
});
