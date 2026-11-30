// Screen text from the shared admin views, with no services or real data.
import { formatDate } from '@buffcore/i18n';
import { render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createAdmin } from '../admin.tsx';
import { EnvironmentView } from '../screens/Environment.tsx';
import { DeadJobsView, dropsOn } from '../screens/jobs/DeadJobsView.tsx';
import { fakeFetch, owner, product, renderIn } from '../test/helpers.tsx';

describe('signed-in console branding', () => {
  it.each([
    ['en', '  Bright Company  ', 'Bright Company'],
    ['es', '  Bright Company  ', 'Bright Company'],
    ['en', '  ', 'example'],
    ['es', '  ', 'example'],
    ['en', undefined, 'example'],
    ['es', undefined, 'example'],
  ] as const)('shows the configured name in %s (%s)', async (locale, displayName, expected) => {
    localStorage.setItem('ape.admin.locale', locale);
    window.history.replaceState(null, '', '/');
    const api = fakeFetch({ 'GET /v1/me': () => ({ body: owner }) });
    const Admin = createAdmin({
      apiUrl: 'http://api.test',
      product: {
        ...product,
        name: 'example',
        ...(displayName === undefined ? {} : { displayName }),
      },
      fetch: api.fetch,
    });
    render(<Admin />);
    const bar = await waitFor(() => {
      const header = document.getElementById('ac-rail-toggle')?.closest('header');
      if (!header) throw new Error('No console top bar');
      return header;
    });
    const name = within(bar).getByText(expected, { selector: 'span' });
    expect(name.textContent).toBe(expected);
    expect(name.getAttribute('translate')).toBe('no');
  });
});

describe('Environment health check labels', () => {
  it.each([
    ['en', ['Database', 'Cache and queues', 'Storage']],
    ['es', ['Base de datos', 'Caché y colas', 'Almacenamiento']],
  ] as const)('names every check emitted by GET /health in %s', (locale, labels) => {
    // health.ts emits these three keys; Status's store checks are database and redis.
    renderIn(
      <EnvironmentView
        product={product}
        environment="development"
        health={{
          status: 'ok',
          checks: { database: 'ok', redis: 'ok', storage: 'ok' },
          release: 'fixture',
        }}
      />,
      locale,
    );
    for (const label of labels) expect(screen.getByText(label)).toBeTruthy();
    expect(document.body.textContent).not.toContain('admin.environment.checks.');
  });
});

describe('the missing-page message', () => {
  it.each([
    ['en', 'There’s no screen here'],
    ['es', 'Aquí no hay ninguna pantalla'],
  ])('says the heading only once in %s', async (locale, title) => {
    localStorage.setItem('ape.admin.locale', locale);
    window.history.replaceState(null, '', '/missing-screen');
    const api = fakeFetch({ 'GET /v1/me': () => ({ body: owner }) });
    const Admin = createAdmin({ apiUrl: 'http://api.test', product, fetch: api.fetch });
    render(<Admin />);
    await screen.findByRole('heading', { level: 1, name: title });
    expect(screen.getAllByText(title)).toHaveLength(1);
  });
});

describe('a retryable failed job', () => {
  it.each([
    ['en', 'Drops on', 'Dropped on'],
    ['es', 'Se descartará el', 'Se descartó el'],
  ])('names its future retention date honestly in %s', (locale, future, past) => {
    const job = {
      id: 'fixture-job',
      name: 'notes.export',
      attempts: 3,
      lastError: null,
      failedAt: '2050-01-01T12:00:00.000Z',
    };
    renderIn(<DeadJobsView jobs={[job]} onRetry={() => {}} onDrop={() => {}} />, locale);
    expect(screen.getByText(`${future} ${formatDate(locale, dropsOn(job))}`)).toBeTruthy();
    expect(document.body.textContent).not.toContain(past);
    expect(
      screen
        .getAllByRole('button')
        .filter((button) => /notes.export/.test(button.getAttribute('aria-label') ?? '')),
    ).toHaveLength(2);
  });
});

describe('sign-in branding', () => {
  it.each([
    ['en', 'Bright Company', 'Bright Company'],
    ['es', 'Bright Company', 'Bright Company'],
    ['en', undefined, 'playground'],
    ['es', undefined, 'playground'],
    ['en', '  ', 'playground'],
    ['es', '', 'playground'],
  ])(
    'uses display name %s / %s, with the key as fallback',
    async (locale, displayName, expected) => {
      localStorage.setItem('ape.admin.locale', locale ?? 'en');
      window.history.replaceState(null, '', '/');
      const configured = displayName === undefined ? product : { ...product, displayName };
      const api = fakeFetch({
        'GET /v1/me': () => ({
          status: 401,
          body: { code: 'not_signed_in', messageKey: 'core.errors.unauthorized' },
        }),
      });
      const Admin = createAdmin({
        apiUrl: 'http://api.test',
        product: configured,
        fetch: api.fetch,
      });
      render(<Admin />);
      await screen.findByRole('textbox');
      expect(screen.getByText(expected ?? '')).toBeTruthy();
      if (expected !== product.name) expect(screen.queryByText(product.name)).toBeNull();
    },
  );
});
