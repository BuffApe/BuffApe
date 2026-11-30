import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { adminCatalog } from '../../../i18n/index.ts';
import { workbenchCatalog } from '../../catalog.ts';
import type { ServerForm } from '../../types.ts';
import { studioCatalog } from '../i18n/index.ts';
import releaseEs from '../i18n/release.es.json' with { type: 'json' };
import { ReleasePage } from './ReleasePage.tsx';
import { type ReleaseFacts, validAddress } from './release-prerequisites.ts';

const main = 'a'.repeat(40);
const ready = (): ReleaseFacts => ({
  runs: {},
  main,
  checks: { commit: main, state: 'passed' },
  snapshot: { commit: main, state: 'passed' },
});
const form: ServerForm = {
  destination: 'notes-demo',
  addressKind: 'domain',
  address: 'notes.example.test',
};

function draw(facts = ready(), server = form, locale = 'en', needsRight?: 'release') {
  const run = vi.fn();
  const translator = createI18n({
    catalogs: [adminCatalog, workbenchCatalog, studioCatalog],
    locale,
    pseudo: true,
  });
  function Harness({ release }: { release: ReleaseFacts }) {
    const [value, setValue] = useState(server);
    return (
      <I18nProvider translator={translator}>
        <ReleasePage
          release={release}
          server={value}
          onServer={setValue}
          onRun={run}
          needsRight={needsRight}
        />
      </I18nProvider>
    );
  }
  const view = render(<Harness release={facts} />);
  const t = (key: string) => translator.t(locale, key);
  return {
    ...view,
    run,
    t,
    rerenderFacts: (release: ReleaseFacts) => view.rerender(<Harness release={release} />),
    button: () => screen.getByRole('button', { name: t('studio.later.rel.approve') }),
    review: () =>
      fireEvent.click(screen.getByRole('button', { name: t('studio.release.reviewButton') })),
  };
}

describe('served release prerequisites', () => {
  it('destination alone stays blocked and shows every prerequisite without calling deploy', () => {
    const f = draw({ runs: {} }, { ...form, address: '' });
    expect(f.button()).toHaveProperty('disabled', true);
    expect(document.querySelectorAll('[data-prerequisite]')).toHaveLength(6);
    for (const reason of ['missing', 'unknown', 'owed'])
      expect(screen.getAllByText(f.t(`studio.release.reason.${reason}`)).length).toBeGreaterThan(0);
    fireEvent.click(f.button());
    expect(f.run).not.toHaveBeenCalled();
  });

  it.each(['en', 'es', 'en-XA', 'ar-XB'])(
    'requires review and an explicit person decision (%s)',
    async (locale) => {
      const f = draw(ready(), form, locale);
      expect(f.button()).toHaveProperty('disabled', true);
      f.review();
      expect(f.button()).toHaveProperty('disabled', false);
      expect(screen.getByRole('status').textContent).toBe(f.t('studio.release.ready'));
      expect(f.run).not.toHaveBeenCalled();
      fireEvent.click(f.button());
      expect(f.run).toHaveBeenCalledExactlyOnceWith('deploy', form);
      expect(f.button()).toHaveProperty('disabled', true);
    },
  );

  it.each([
    ['checks', undefined, 'unknown'],
    ['checks', 'failed', 'failed'],
    ['checks', 'running', 'running'],
    ['snapshot', undefined, 'owed'],
    ['snapshot', 'unknown', 'owed'],
    ['snapshot', 'failed', 'snapshotFailed'],
    ['snapshot', 'running', 'snapshotRunning'],
  ] as const)('blocks %s %s even after reviewing the form', (key, state, reason) => {
    const facts = ready();
    facts[key] = state ? { commit: main, state } : undefined;
    const f = draw(facts);
    f.review();
    expect(f.button()).toHaveProperty('disabled', true);
    const row = document.querySelector(`[data-prerequisite=${key}]`);
    expect(row?.getAttribute('data-result')).toBe(reason);
    // The row's own value, not only the disabled button.
    expect(row?.querySelector('dd')?.textContent).toBe(f.t(`studio.release.reason.${reason}`));
    expect(screen.getByRole('status').textContent).toBe(f.t(`studio.release.reason.${reason}`));
    fireEvent.click(f.button());
    expect(f.run).not.toHaveBeenCalled();
  });

  it.each([
    ['passed', 'passed'],
    ['failed', 'snapshotFailed'],
    ['running', 'snapshotRunning'],
    ['unknown', 'owed'],
  ] as const)(
    'maps the snapshot proof %s to the row %s, and never unknown to failed',
    (state, reason) => {
      const facts = ready();
      facts.snapshot = { commit: main, state };
      // Proof that did not run reads the same way whatever the run cache says.
      facts.runs = { 'post-merge': { state: 'failed' } };
      const f = draw(facts);
      expect(
        document.querySelector('[data-prerequisite=snapshot]')?.getAttribute('data-result'),
      ).toBe(reason);
      expect(f.button()).toHaveProperty('disabled', true);
    },
  );

  it('reads snapshot proof for another commit as owed, not failed', () => {
    const facts = ready();
    facts.snapshot = { commit: 'b'.repeat(40), state: 'failed' };
    draw(facts);
    expect(
      document.querySelector('[data-prerequisite=snapshot]')?.getAttribute('data-result'),
    ).toBe('owed');
  });

  it('rejects old proof, missing main and cached unbound runs', () => {
    const f = draw();
    f.review();
    for (const facts of [
      { ...ready(), checks: { commit: 'old', state: 'passed' as const } },
      { ...ready(), snapshot: { commit: 'old', state: 'passed' as const } },
      { ...ready(), main: undefined },
      {
        runs: {
          verify: { state: 'passed' as const },
          snapshot: { state: 'passed' as const },
          'post-merge': { state: 'passed' as const },
        },
      },
    ]) {
      f.rerenderFacts(facts);
      expect(f.button()).toHaveProperty('disabled', true);
      fireEvent.click(f.button());
    }
    expect(f.run).not.toHaveBeenCalled();
  });

  it('reads an older server with no release fact as unknown and points to ape deploy', () => {
    const f = draw({ runs: { 'post-merge': { state: 'passed' } } });
    f.review();
    const row = document.querySelector('[data-prerequisite=checks]');
    expect(row?.getAttribute('data-result')).toBe('unknown');
    expect(row?.querySelector('dd')?.textContent).toBe(f.t('studio.release.reason.unknown'));
    expect(row?.querySelector('dd')?.textContent).toMatch(/ape deploy/);
    expect(f.button()).toHaveProperty('disabled', true);
  });

  it.each(['en', 'es'])(
    'reads a main with no scenes as not required in a passed tone, never owed (%s)',
    (locale) => {
      const f = draw({ runs: {}, main, required: false }, form, locale);
      f.review();
      for (const key of ['checks', 'snapshot']) {
        const row = document.querySelector<HTMLElement>(`[data-prerequisite=${key}]`);
        expect(row?.getAttribute('data-result')).toBe('notRequired');
        expect(row?.style.color).toBe('var(--success-ink)');
        expect(row?.querySelector('dd')?.textContent).toBe(
          f.t('studio.release.reason.notRequired'),
        );
      }
      expect(screen.queryByText(f.t('studio.release.reason.owed'))).toBeNull();
      expect(f.button()).toHaveProperty('disabled', false);
      expect(screen.getByRole('status').textContent).toBe(f.t('studio.release.ready'));
    },
  );

  it('ships the Spanish words with their accents, so a corrupt catalog fails', () => {
    const f = draw(ready(), form, 'es');
    expect(f.t('studio.release.key.address')).toBe('Dirección pública');
    expect(f.t('studio.release.reason.snapshotFailed')).toBe(
      'La captura tras integrar falló. Corrige sus hallazgos y repítela.',
    );
    expect(screen.getByText('Permiso de publicación')).toBeTruthy();
    expect(screen.getByText('Dirección pública')).toBeTruthy();
    for (const [key, text] of Object.entries(releaseEs))
      expect(text, key).not.toMatch(/\p{L}\?\p{L}/u);
    expect(Object.values(releaseEs).join('')).toMatch(/[áéíóúñ]/);
  });

  it('puts failed rows first, with the icon, label and value together in an error tone', () => {
    const facts = ready();
    facts.snapshot = { commit: main, state: 'failed' };
    const f = draw(facts, { ...form, address: '' });
    const row = document.querySelector<HTMLElement>('[data-prerequisite]');
    expect(row?.dataset.prerequisite).toBe('snapshot');
    expect(row?.style.display).toBe('flex');
    expect(row?.style.color).toBe('var(--error-ink)');
    expect(row?.querySelector('svg')).toBeTruthy();
    expect(within(row as HTMLElement).getByText(f.t('studio.release.key.snapshot'))).toBeTruthy();
    expect(
      within(row as HTMLElement).getByText(f.t('studio.release.reason.snapshotFailed')),
    ).toBeTruthy();
  });

  it.each(['SSH destination', 'Address', 'kind'])(
    'editing %s invalidates review even after undo',
    (label) => {
      const f = draw();
      f.review();
      expect(f.button()).toHaveProperty('disabled', false);
      if (label === 'kind') fireEvent.click(screen.getByRole('radio', { name: /Only my network/ }));
      else
        fireEvent.change(screen.getByRole('textbox', { name: label }), {
          target: { value: label === 'Address' ? 'changed.example.test' : 'another-target' },
        });
      expect(f.button()).toHaveProperty('disabled', true);
      if (label === 'kind') fireEvent.click(screen.getByRole('radio', { name: /^A domain/ }));
      else
        fireEvent.change(screen.getByRole('textbox', { name: label }), {
          target: { value: label === 'Address' ? form.address : form.destination },
        });
      expect(f.button()).toHaveProperty('disabled', true);
      f.review();
      expect(f.button()).toHaveProperty('disabled', false);
      expect(f.run).not.toHaveBeenCalled();
    },
  );

  it('cannot approve with all proof when the release right is missing', () => {
    const f = draw(ready(), form, 'es', 'release');
    f.review();
    expect(f.button()).toHaveProperty('disabled', true);
    expect(screen.getByRole('status').textContent).toBe(f.t('studio.release.reason.right'));
    fireEvent.click(f.button());
    expect(f.run).not.toHaveBeenCalled();
  });

  it.each(['', 'https://notes.example.test', 'bad host', '-a.test', 'a..test', '1.2.3.999'])(
    'invalid address %s cannot be reviewed',
    (address) => {
      const f = draw(ready(), { ...form, address });
      expect(
        screen.getByRole('button', { name: f.t('studio.release.reviewButton') }),
      ).toHaveProperty('disabled', true);
      f.review();
      expect(f.button()).toHaveProperty('disabled', true);
      expect(f.run).not.toHaveBeenCalled();
    },
  );

  it('retains network address support without accepting schemes, options or paths', () => {
    for (const address of [
      '192.0.2.10',
      'fd00::1',
      'FD00:0000:0000:0000:0000:0000:0000:0001',
      'notes',
      'notes.lan',
    ])
      expect(validAddress({ ...form, addressKind: 'network', address })).toBe(true);
    for (const address of [
      'https://notes',
      '-notes',
      'notes/path',
      '300.1.2.3',
      'x:y',
      'a@host',
      '::1]/path',
    ])
      expect(validAddress({ ...form, addressKind: 'network', address })).toBe(false);
  });
});
