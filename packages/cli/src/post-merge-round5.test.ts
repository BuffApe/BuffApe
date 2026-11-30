import { afterEach, expect, it, vi } from 'vitest';
import { t } from './commands/change-merge.en.ts';
import { commandEnvironment } from './commands/ui/command-environment.ts';
import { clearProducts, product, put } from './test/change-environment-fixture.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  clearProducts();
});

it.each(['en', 'es'])('names the gate-clearing studio Snapshot in %s', (locale) => {
  vi.stubEnv('LC_ALL', locale);
  expect(t('change.merge.snapshot')).toContain(
    locale === 'en' ? 'Open the studio and run Snapshot' : 'Abre el estudio y ejecuta Captura',
  );
  expect(t('change.merge.snapshot')).not.toContain('pnpm ape prototype snapshot');
});

it('keeps short inherited and dotenv values readable and hides private values from six characters', () => {
  const { root } = product();
  put(
    root,
    '.env',
    'DOTENV_ONE=1\nDOTENV_TRUE=true\nDOTENV_EMPTY=\nDOTENV_PORT=587\nDOTENV_FIVE=abcde\nDOTENV_SIX=abcdef\n',
  );
  const source = {
    PRIVATE_PASSWORD: '1',
    PRIVATE_TOKEN: 'true',
    SECRET: '0',
    KEY: 'false',
    SHELL_EMPTY: '',
    PRIVATE_UNKNOWN: 'q',
    DOTENV_EMPTY: 'false',
    TURBO_CONCURRENCY: '2',
    SMTP_PORT: '587',
    PRIVATE_SIX: 'uvwxyz',
    PRIVATE_LONG: 'long-private-value',
  };
  const protectedEnv = commandEnvironment(root, source);
  expect(
    protectedEnv.redact('true false 0 1 q 2:1 587 abcde abcdef uvwxyz long-private-value'),
  ).toBe('true false 0 1 q 2:1 587 abcde [redacted] [redacted] [redacted]');
  put(root, '.env', '');
  const shellOnly = commandEnvironment(root, source);
  expect(shellOnly.redact('password=1 token=true secret=0 key=false q')).toBe(
    'password=1 token=true secret=0 key=false q',
  );
  const publicOnly = commandEnvironment(root, { DEV: 'true', FORCE_COLOR: '1', APE_API_PORT: '0' });
  expect(publicOnly.redact('true 1 0')).toBe('true 1 0');
});
