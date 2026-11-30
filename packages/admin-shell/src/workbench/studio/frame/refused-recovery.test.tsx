import { contrastRatio } from '@buffcore/tokens';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { theme } from '../../theme.ts';
import { AgentPanel } from './AgentPanel.tsx';
import type { ControlledAgent, TurnControls, TurnMessage } from './panelControls.ts';

type Tool = NonNullable<TurnMessage['tool']>;
const call = (tool: Tool): TurnMessage => ({ from: 'system', text: '', agent: 'claude', tool });

async function panel(messages: TurnMessage[], turn: TurnControls = {}, running = false) {
  const agent: ControlledAgent = { name: 'Claude Code', about: 'Brief', messages, running, turn };
  await act(async () => {
    render(
      <LoopLocale>
        <AgentPanel agent={agent} where="this computer" />
      </LoopLocale>,
    );
  });
}
const refused = (verb: Tool['verb'], target: string) =>
  call({ verb, targets: [target], refused: true });
const sent = (onSay: ReturnType<typeof vi.fn>) => onSay.mock.calls.map(([text]) => text);
const AGAIN = 'Ask the agent to try again';

describe('recovering from a refused call', () => {
  it('names the call and its reason, and never says it was done', async () => {
    await panel([refused('ran', 'pnpm ape prototype data --json')], { onSay: vi.fn() });
    expect(screen.getByText('Not completed: the agent was refused')).toBeTruthy();
    expect(screen.getByText('Running pnpm ape prototype data --json')).toBeTruthy();
    expect(screen.getAllByText('Not allowed in this step').length).toBeGreaterThan(1);
    expect(screen.queryByText(/succe|Done in/i)).toBeNull();
    expect(screen.queryByText(/grant|permission|retry/i)).toBeNull();
  });

  it('asks again by naming the same call, as an ordinary message', async () => {
    const onSay = vi.fn();
    await panel([refused('read', 'design/welcome.md')], { onSay });
    fireEvent.click(screen.getByRole('button', { name: AGAIN }));
    expect(sent(onSay)).toEqual([
      'Please try this again, with the access you already have: Reading design/welcome.md. If it is refused again, say so; do not report it as done.',
    ]);
  });

  it('continues by saying the call was skipped', async () => {
    const onSay = vi.fn();
    await panel([refused('ran', 'pnpm ape prototype data --json')], { onSay });
    fireEvent.click(screen.getByRole('button', { name: 'Continue without it' }));
    expect(sent(onSay)).toEqual([
      'Continue without this: Running pnpm ape prototype data --json. It was skipped, so do not report its result or changes.',
    ]);
  });

  it.each([
    ['edit', 'design/Welcome.tsx'],
    ['write', 'design/welcome.md'],
    ['search', 'welcome'],
    ['other', 'Task'],
  ] as const)('offers only to continue after a refused %s', async (verb, target) => {
    await panel([refused(verb, target)], { onSay: vi.fn() });
    expect(screen.queryByRole('button', { name: AGAIN })).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue without it' })).toBeTruthy();
  });

  it.each([
    ['read', '.env.local'],
    ['read', 'config/id_rsa'],
    ['ran', 'cat .secrets/prod.json'],
    ['ran', 'echo $API_TOKEN'],
    ['read', 'C:\\keys\\.env'],
    ['ran', 'cat ".env"'],
    ['ran', "cat '.env.local'"],
    ['ran', 'Get-Content -Path ".env"'],
    ['ran', 'node --env-file=.env server.js'],
    ['ran', 'cat config/prod.env'],
    ['ran', 'node -e "console.log(process.env.DATABASE_URL)"'],
    ['ran', 'echo $OPENAI_API_KEY'],
    ['ran', 'cat ~/keys/id_ecdsa'],
    ['ran', 'cat api_key.txt'],
    ['read', 'backups/prod.dump'],
    ['read', 'data/app.db'],
    ['read', 'dev.sqlite'],
  ] as const)('hides a private call (%s %s): no details, only continue', async (verb, target) => {
    const onSay = vi.fn();
    await panel([refused(verb, target)], { onSay });
    // The refused tool line is the transcript's own; only the recovery notice is under test.
    const notice = screen.getByText('Not completed: the agent was refused').closest('li');
    expect(notice?.textContent).not.toContain(target);
    expect(within(notice as HTMLElement).queryByRole('button', { name: AGAIN })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue without it' }));
    expect(sent(onSay).join()).not.toContain(target);
    expect(sent(onSay).join()).toMatch(/\)\. It was skipped/);
    expect(notice?.textContent).not.toMatch(/copy|paste|worktree|shell/i);
  });

  it('cuts a long target by code point, marks the cut and offers only to continue', async () => {
    const onSay = vi.fn();
    // An emoji (two UTF-16 units) is the 300th character, where the cut falls.
    const long = `git commit -m "${'a'.repeat(284)}\u{1F600}tail`;
    expect(Array.from(long).indexOf('\u{1F600}')).toBe(299);
    await panel([refused('ran', long)], { onSay });
    const notice = screen.getByText('Not completed: the agent was refused').closest('li');
    const shown = `Running ${Array.from(long).slice(0, 300).join('')}…`;
    expect(shown).toContain('\u{1F600}…');
    expect(within(notice as HTMLElement).getByText(shown)).toBeTruthy();
    expect(notice?.textContent).not.toContain('tail');
    expect(within(notice as HTMLElement).queryByRole('button', { name: AGAIN })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue without it' }));
    expect(sent(onSay)).toEqual([
      `Continue without this: ${shown}. It was skipped, so do not report its result or changes.`,
    ]);
  });

  it.each([
    ['Running pnpm exec vitest run [redacted].test.tsx', '[redacted]'],
    ['mail [email] now', '[email]'],
    ['curl -u [key] https://example.test', '[key]'],
    ['curl -H "x: [jwt]" https://example.test', '[jwt]'],
    ['pnpm ape migrate down [number]', '[number]'],
  ] as const)(
    'treats a target the CLI redacted (%s) like a cut one: only continue',
    async (target, mark) => {
      const onSay = vi.fn();
      await panel([refused('ran', target)], { onSay });
      const notice = screen.getByText('Not completed: the agent was refused').closest('li');
      expect(notice?.textContent).toContain(mark);
      expect(within(notice as HTMLElement).queryByRole('button', { name: AGAIN })).toBeNull();
      expect(notice?.textContent).toMatch(/shortened or redacted/);
      fireEvent.click(screen.getByRole('button', { name: 'Continue without it' }));
      expect(sent(onSay)).toEqual([
        `Continue without this: Running ${target}. It was skipped, so do not report its result or changes.`,
      ]);
    },
  );

  it('says a cut target was shortened or redacted', async () => {
    await panel([refused('ran', 'x'.repeat(301))], { onSay: vi.fn() });
    expect(screen.getByText(/shortened or redacted/)).toBeTruthy();
  });

  it('keeps asking again for a target of 300 code points holding an emoji (301 UTF-16 units)', async () => {
    const target = `echo ${'a'.repeat(294)}\u{1F600}`;
    expect(Array.from(target)).toHaveLength(300);
    expect(target.length).toBe(301);
    await panel([refused('ran', target)], { onSay: vi.fn() });
    expect(screen.getByRole('button', { name: AGAIN })).toBeTruthy();
    expect(screen.queryByText(/…/)).toBeNull();
  });

  it.each([
    ['read', 'C:/Users/me/BuffCore/.envrc'],
    ['read', 'C:/Users/me/BuffCore/.env_local'],
    ['read', 'C:/Users/me/BuffCore/.environment'],
    ['read', 'C:/Users/me/BuffCore/.git/config'],
    ['read', 'C:\\Users\\me\\BuffCore\\.git\\config'],
  ] as const)(
    'hides a linked-read secret (%s %s): no path, only continue',
    async (verb, target) => {
      const onSay = vi.fn();
      await panel([refused(verb, target)], { onSay });
      const notice = screen.getByText('Not completed: the agent was refused').closest('li');
      expect(notice?.textContent).not.toContain(target);
      expect(within(notice as HTMLElement).queryByRole('button', { name: AGAIN })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Continue without it' }));
      expect(sent(onSay).join()).not.toContain(target);
    },
  );

  it('still offers asking again for a target of exactly 300 characters', async () => {
    await panel([refused('ran', 'x'.repeat(300))], { onSay: vi.fn() });
    expect(screen.getByRole('button', { name: AGAIN })).toBeTruthy();
    expect(screen.queryByText(/…/)).toBeNull();
  });

  it('offers no fix, no setup and no unrestricted shell: the studio grants nothing', async () => {
    await panel([refused('other', 'Task')], { onSay: vi.fn() });
    const notice = screen.getByText('Not completed: the agent was refused').closest('li');
    expect(notice?.textContent).toMatch(/can’t change what the agent is allowed to do/);
    expect(notice?.textContent).not.toMatch(/settings|terminal|install|bypass|unrestricted/i);
  });

  it('is disabled while the studio cannot send', async () => {
    await panel([refused('ran', 'pnpm test')], {});
    for (const name of [AGAIN, 'Continue without it'])
      expect(screen.getByRole('button', { name })).toHaveProperty('disabled', true);
  });

  it.each([
    ['the agent is still running', [refused('ran', 'pnpm test')], true],
    [
      'the person already answered',
      [refused('ran', 'pnpm test'), { from: 'you', text: 'ok' } as TurnMessage],
      false,
    ],
    ['no call was refused', [call({ verb: 'ran', targets: ['pnpm test'] })], false],
  ] as const)('shows nothing when %s', async (_why, messages, running) => {
    await panel([...messages], { onSay: vi.fn() }, running);
    expect(screen.queryByText('Not completed: the agent was refused')).toBeNull();
  });

  it('leaves a permission notice to its own two buttons', async () => {
    await panel(
      [
        refused('read', '../reference/a.md'),
        {
          from: 'system',
          text: '',
          permission: {
            path: '../reference',
            setting: 'permissions.additionalDirectories',
            file: '.claude/settings.local.json',
          },
        },
      ],
      { onSay: vi.fn(), onSkip: vi.fn(), onRetry: vi.fn() },
    );
    expect(screen.queryByText('Not completed: the agent was refused')).toBeNull();
    expect(screen.getByRole('button', { name: 'Go on without it' })).toBeTruthy();
  });

  // The buttons sit on the attention banner's tint, in the banner's own text colour, in every mode.
  it.each([
    ['sendable', { onSay: vi.fn() }],
    ['disabled', {}],
  ] as const)('keeps the %s buttons readable on the banner in every mode', async (_state, turn) => {
    await panel([refused('read', 'design/welcome.md')], turn);
    const notice = screen.getByText('Not completed: the agent was refused').closest('li');
    const banner = within(notice as HTMLElement).getByRole('alert');
    const ground = /var\(--([\w-]+)\)/.exec(banner.style.background)?.[1];
    expect(ground).toBe('attention-tint');
    for (const name of [AGAIN, 'Continue without it']) {
      const button = screen.getByRole('button', { name });
      const ink = /var\(--([\w-]+)\)/.exec(button.style.color)?.[1];
      expect(ink).toBe('text-body');
      for (const mode of ['light', 'dark', 'contrast'] as const) {
        const colors = theme.color[mode] as Record<string, string>;
        const ratio = contrastRatio(colors[ink as string] ?? '', colors[ground as string] ?? '');
        expect(ratio, `${mode}: ${name}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
