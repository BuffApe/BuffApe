import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { PrototypeSnapshot, type PrototypeSnapshotProps } from './PrototypeSnapshot.tsx';
import { SnapshotProblems } from './SnapshotProblems.tsx';

const source = { change: 'C-001', checkout: 'sample/notes', commit: 'a'.repeat(40), dirty: false };
const raw =
  'Error: private-stderr C:\\machine\\node_modules\\tool.js:42\n    at internal (file:///private/tool.js:7:1)';
const defaults: PrototypeSnapshotProps = {
  pending: false,
  record: { busy: false, recorded: false },
  onSave: vi.fn(),
  onStart: vi.fn(),
  onStop: vi.fn(),
  onRecord: vi.fn(),
};

it('renders allowed markup as text, never as HTML', () => {
  const page = render(
    <LoopLocale locale="en">
      <SnapshotProblems
        reply={{
          source,
          status: 'failed',
          problems: [{ path: 'src/view.tsx', line: 12, message: '<button>' }],
          problemCount: 1,
        }}
      />
    </LoopLocale>,
  );
  expect(screen.getByRole('listitem').textContent).toBe('src/view.tsx:12  <button>');
  expect(page.container.querySelector('button')).toBeNull();
  expect(screen.getByRole('alert').textContent).toBe('1 problem needs attention.');
});

describe.each(['en', 'es'])('%s failed snapshot', (locale) => {
  const title = locale === 'es' ? 'Problemas de la instantánea' : 'Snapshot problems';
  const retry = locale === 'es' ? 'Reintentar instantánea' : 'Retry snapshot';
  const view = (count?: number) =>
    render(
      <LoopLocale locale={locale}>
        <PrototypeSnapshot
          {...defaults}
          reply={{
            status: 'failed',
            source,
            output: raw,
            ...(count === undefined
              ? {}
              : {
                  problems: Array.from({ length: count }, (_, i) => ({
                    path: 'src/view.tsx',
                    line: i + 1,
                    message: 'Fix [redacted]',
                  })),
                  problemCount: count,
                }),
          }}
        />
      </LoopLocale>,
    );

  it.each([undefined, 0])('uses one translated sentence without usable findings (%s)', (count) => {
    const page = view(count);
    const region = screen.getByRole('region', { name: title });
    expect(region.textContent).toBe(
      locale === 'es'
        ? 'La captura falló antes de poder enumerar problemas; vuelve a tomarla.'
        : 'Snapshot failed before any problems could be listed; take it again.',
    );
    expect(within(region).queryAllByRole('listitem')).toHaveLength(0);
    expect(page.container.textContent).not.toContain('private-stderr');
    expect(screen.getByRole('button', { name: retry })).toHaveProperty('disabled', false);
  });

  it.each([1, 2, 23])('shows only structured lines and the singular/plural count (%s)', (count) => {
    const page = view(count);
    const region = screen.getByRole('region', { name: title });
    const rows = within(region).getAllByRole('listitem');
    expect(rows).toHaveLength(Math.min(20, count));
    expect(rows[0]?.textContent).toBe('src/view.tsx:1  Fix [redacted]');
    expect(region.textContent).toContain(
      locale === 'es'
        ? `${count} ${count === 1 ? 'problema necesita' : 'problemas necesitan'} atención.`
        : `${count} ${count === 1 ? 'problem needs' : 'problems need'} attention.`,
    );
    if (count > 20)
      expect(region.textContent).toContain(locale === 'es' ? 'y 3 más' : 'and 3 more');
    for (const text of ['private-stderr', 'C:', 'node_modules', 'at internal'])
      expect(page.container.textContent).not.toContain(text);
    expect(screen.getByRole('button', { name: retry })).toHaveProperty('disabled', false);
  });
});

describe.each(['en', 'es'])('%s scenes drawn without an API', (locale) => {
  const label = locale === 'es' ? 'dibujada sin API' : 'drawn without an API';
  const reused = locale === 'es' ? 'reutilizada de abc0123' : 'reused from abc0123';
  const passed = (
    result: NonNullable<PrototypeSnapshotProps['reply']>['result'],
    available?: boolean,
  ) => (
    <LoopLocale locale={locale}>
      <PrototypeSnapshot
        {...defaults}
        available={available}
        reply={{ status: 'passed', source, proof: source, linked: true, recordable: true, result }}
      />
    </LoopLocale>
  );

  it('labels each such scene beside the reused ones, with the same chip', () => {
    const page = render(
      passed({
        scenes: 3,
        reused: [{ scene: 'home', commit: 'abc0123' }],
        withoutApi: ['inbox', 'orders'],
      }),
    );
    expect(screen.getAllByText(label)).toHaveLength(2);
    expect(screen.getAllByText(reused)).toHaveLength(1);
    const chip = screen.getAllByText(label)[0] as HTMLElement;
    expect(chip.className).toBe((screen.getByText(reused) as HTMLElement).className);
    expect(screen.getByText('inbox').parentElement?.textContent).toContain(label);
    expect(screen.getByText('orders')).toBeTruthy();
    page.unmount();
  });

  it('shows no label when no scene was drawn without an API', () => {
    render(passed({ scenes: 3 }));
    expect(screen.queryByText(label)).toBeNull();
  });

  it('keeps Take and Save for a linked change and Record closed', () => {
    render(passed({ scenes: 1 }));
    const names =
      locale === 'es'
        ? ['Tomar instantánea', 'Guardar este paso', 'Registrar versión']
        : ['Take snapshot', 'Save this step', 'Record version'];
    const disabled = names.map(
      (name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled,
    );
    expect(disabled).toEqual([false, false, true]);
  });

  it('needs no stack of main’s for a change in its own checkout', () => {
    render(passed({ scenes: 1 }, false));
    const take = locale === 'es' ? 'Tomar instantánea' : 'Take snapshot';
    expect((screen.getByRole('button', { name: take }) as HTMLButtonElement).disabled).toBe(false);
  });
});
