import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failureSentence } from './commands/ui/chat/failure.ts';

const reset = new Date('2026-11-06T20:40:00Z');
const when = (locale: string, date = reset) =>
  new Intl.DateTimeFormat(locale, {
    ...(date.toDateString() === new Date().toDateString() ? {} : { dateStyle: 'medium' }),
    timeStyle: 'short',
  }).format(date);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-06T12:00:00Z'));
  vi.stubEnv('LC_ALL', 'en_US.UTF-8');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('rate-limit sentences (UX-043)', () => {
  it.each(['allowed', 'allowed_warning'])(
    'ignores %s events beside unrelated failures',
    (status) => {
      const allowed = JSON.stringify({
        type: 'rate_limit_event',
        rate_limit_info: { status, resetsAt: reset.getTime() / 1000 },
      });
      const network = JSON.stringify({
        type: 'error',
        error: { message: 'Network connection failed' },
      });
      expect(failureSentence('claude', `${allowed}\n${network}`)).toBe(
        'The agent stopped: Network connection failed',
      );
      expect(failureSentence('claude', `${allowed}\nprocess crashed`)).toBe(
        'The agent stopped. Details has what it said.',
      );
    },
  );

  it.each([
    { status: 'allowed', resetsAt: reset.getTime() / 1000 },
    { type: 'rate_limit_event', status: 'allowed', resetsAt: reset.getTime() / 1000 },
    {
      type: 'rate_limit_event',
      resetsAt: reset.getTime() / 1000,
      rate_limit_info: { status: 'allowed' },
    },
  ])('does not take a reset time from an allowed object: %j', (allowed) => {
    const raw = `Rate limit exceeded\n${JSON.stringify(allowed)}`;
    expect(failureSentence('claude', raw)).toBe(
      'Claude Code reached its rate limit; wait and try again.',
    );
  });

  it('takes the rejected reset time instead of an earlier allowed event', () => {
    const allowed = JSON.stringify({
      type: 'rate_limit_event',
      rate_limit_info: { status: 'allowed', resetsAt: reset.getTime() / 1000 },
    });
    const later = new Date('2026-11-07T20:40:00Z');
    const rejected = JSON.stringify({
      type: 'rate_limit_event',
      rate_limit_info: { status: 'rejected', resetsAt: later.getTime() / 1000 },
    });
    expect(failureSentence('claude', `${allowed}\n${rejected}`)).toBe(
      `Claude Code reached its rate limit; try again after ${when('en', later)}.`,
    );
  });

  it.each([
    JSON.stringify({ message: 'Rate limit exceeded', reset_at: '2026-11-05T20:40:00Z' }),
    'Rate limit exceeded; resets at 2026-11-05T20:40:00Z',
  ])('retains a past reset time reported by the CLI: %s', (raw) => {
    expect(failureSentence('claude', raw)).toBe(
      `Claude Code reached its rate limit; try again after ${when('en', new Date('2026-11-05T20:40:00Z'))}.`,
    );
  });

  it.each([
    {
      type: 'error',
      error: {
        type: 'rate_limit_error',
        message: 'Rate limit exceeded',
        reset_at: reset.toISOString(),
      },
    },
    {
      type: 'result',
      is_error: true,
      errors: ['Rate limit exceeded'],
      reset_at: reset.getTime() / 1000,
    },
    {
      type: 'rate_limit_event',
      rate_limit_info: { status: 'rejected', resetsAt: reset.getTime() / 1000 },
    },
    { error: { code: 'rate_limit_exceeded', metadata: { resets_at: reset.getTime() } } },
  ])('uses a structured reset time: %j', (event) => {
    expect(failureSentence('claude', JSON.stringify(event))).toBe(
      `Claude Code reached its rate limit; try again after ${when('en')}.`,
    );
  });

  it('prefers structured time to a different time in the text', () => {
    const raw = JSON.stringify({
      error: { message: 'Rate limit exceeded; resets 11pm', reset_at: reset.toISOString() },
    });
    expect(failureSentence('codex', raw)).toBe(
      `Codex reached its rate limit; try again after ${when('en')}.`,
    );
  });

  it('finds the structured field in a later JSON line', () => {
    const raw = `Rate limit exceeded\n${JSON.stringify({ error: { reset_at: reset.toISOString() } })}`;
    expect(failureSentence('claude', raw)).toContain(`after ${when('en')}`);
  });

  it('uses the studio language for both the sentence and Intl time', () => {
    vi.stubEnv('LC_ALL', 'es_ES.UTF-8');
    expect(
      failureSentence(
        'claude',
        JSON.stringify({ message: 'Rate limit exceeded', resetAt: reset.toISOString() }),
      ),
    ).toBe(
      `Claude Code alcanzó su límite de solicitudes; inténtalo de nuevo después de ${when('es')}.`,
    );
  });

  it('includes the date when the reset is on another day', () => {
    const date = new Date('2026-11-09T20:40:00Z');
    expect(
      failureSentence('opencode', `Rate limit exceeded; resets at ${date.toISOString()}`),
    ).toBe(`OpenCode reached its rate limit; try again after ${when('en', date)}.`);
  });

  it.each(['3:40pm', '15:40'])('formats a plain reset clock through Intl: %s', (clock) => {
    const date = new Date();
    date.setHours(15, 40, 0, 0);
    expect(failureSentence('claude', `You've hit your limit · resets ${clock}`)).toBe(
      `Claude Code reached its rate limit; try again after ${when('en', date)}.`,
    );
  });

  it('converts a Claude clock with its named zone into the studio machine zone', () => {
    const date = new Date('2026-11-06T20:40:00Z');
    expect(
      failureSentence('claude', "You've hit your limit · resets 3:40pm (America/New_York)"),
    ).toBe(`Claude Code reached its rate limit; try again after ${when('en', date)}.`);
  });

  it.each([
    'Rate limit exceeded',
    'Too many requests',
    'Usage limit reached; resets eventually',
    'Rate limit exceeded; resets 29:99pm',
    'Rate limit exceeded; resets 3pm (Unknown/Zone)',
    JSON.stringify({ error: { message: 'Rate limit exceeded', reset_at: 'not-a-time' } }),
    JSON.stringify({ error: { message: 'Rate limit exceeded', reset_at: null } }),
  ])('keeps the existing sentence without a usable reset time: %s', (raw) => {
    expect(failureSentence('claude', raw)).toBe(
      'Claude Code reached its rate limit; wait and try again.',
    );
  });

  it('keeps signed-out failures ahead of rate limits', () => {
    expect(failureSentence('claude', 'Rate limit exceeded; resets 3pm', true)).toBe(
      'Claude Code is not signed in; sign in through its CLI and try again.',
    );
  });
});
