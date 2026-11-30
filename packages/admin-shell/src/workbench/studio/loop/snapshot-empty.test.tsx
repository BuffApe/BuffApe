import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { PrototypeSnapshot, type PrototypeSnapshotProps } from './PrototypeSnapshot.tsx';

const source = { change: 'C-001', checkout: 'sample/notes', commit: 'a'.repeat(40), dirty: false };
const idle = { source, status: 'idle' } as const;
const defaults: PrototypeSnapshotProps = {
  pending: false,
  record: { busy: false, recorded: false },
  onSave: vi.fn(),
  onStart: vi.fn(),
  onStop: vi.fn(),
  onRecord: vi.fn(),
};

describe.each(['en', 'es'])('%s snapshot empty words', (locale) => {
  const take = locale === 'es' ? 'Tomar instantánea' : 'Take snapshot';
  const unlock =
    locale === 'es' ? 'Añade primero un cambio en Plan.' : 'Add a change in Plan first.';
  const empty =
    locale === 'es'
      ? 'Aún no hay nada registrado. Toma una instantánea para empezar.'
      : 'Nothing recorded yet. Take a snapshot to start.';
  const view = (props: Partial<PrototypeSnapshotProps>) => (
    <LoopLocale locale={locale}>
      <PrototypeSnapshot {...defaults} {...props} />
    </LoopLocale>
  );

  it('explains the missing change, then keeps the snapshot invitation when enabled', () => {
    const page = render(view({ empty: true }));
    expect(screen.getByText(unlock)).toBeTruthy();
    expect(screen.queryByText(empty)).toBeNull();
    expect(screen.getByRole('button', { name: take })).toHaveProperty('disabled', true);

    page.rerender(view({ empty: true, reply: idle }));
    expect(screen.queryByText(unlock)).toBeNull();
    expect(screen.getByText(empty)).toBeTruthy();
    expect(screen.getByRole('button', { name: take })).toHaveProperty('disabled', false);
  });

  it.each<[string, Partial<PrototypeSnapshotProps>, boolean]>([
    ['read failure', { failure: 'source read failed' }, true],
    ['ready source', { reply: idle }, false],
    ['unsaved source', { reply: { ...idle, source: { ...source, dirty: true } } }, true],
    ['linked checkout', { reply: { ...idle, linked: true } }, false],
    ['running snapshot', { reply: { ...idle, status: 'running' } }, true],
    ['pending snapshot', { reply: idle, pending: true }, true],
    ['recording', { reply: idle, record: { ...defaults.record, busy: true } }, true],
  ])('never suggests adding a change for %s', (_name, props, disabled) => {
    const page = render(view({ empty: true }));
    expect(screen.getByText(unlock)).toBeTruthy();
    expect(screen.getByRole('button', { name: take })).toHaveProperty('disabled', true);

    page.rerender(view(props));
    expect(screen.queryByText(unlock)).toBeNull();
    expect(screen.queryByText(empty)).toBeNull();
    expect(screen.getByRole('button', { name: take })).toHaveProperty('disabled', disabled);
  });
});
