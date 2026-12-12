import { limitedLevel, type StudioState, type Viewer } from '@buffcore/contracts/workbench';
import { vi } from 'vitest';
import type { Level } from '../../studio/types.ts';
import { loopFacts } from './loop-fixture.tsx';

/**
 * A fake studio server that answers like the real one: the working copy, main's committed level
 * and the effective level (a pending downgrade limits it), served as /api/studio's two level facts.
 * `reset()` moves main's commit (git reset) while the working copy stays as it is. `failRead` makes
 * the read fail, `delay` and `stall` make reads late; `partial` commits but reports the index cleanup as failed; `rights` serves the
 * state to a hosted viewer, who without read:agents gets neither the file nor the level facts
 * (`leak` serves the file anyway, to prove the page does not rely on that).
 */
export function levelServer(
  options: { fields?: boolean; refuse?: boolean; rights?: Viewer['rights'] } = {},
) {
  const server = {
    working: 'guide' as Level,
    committed: 'guide' as Level,
    refuse: options.refuse ?? false,
    fields: options.fields ?? true,
    rights: options.rights,
    leak: false,
    /** Serve a planned product, so the Brief page has its brief. */
    plan: false,
    failRead: false,
    /** Every read answers this many ms late, with what it knew when it was asked. */
    delay: 0,
    /** The next read answers when this settles, with what it knew when it was asked. */
    stall: null as Promise<void> | null,
    partial: false,
    /** What a refusing hook says, as the real route's detail carries it. */
    reason: '',
    /** Never ask, kept only with Autopilot, as the real route keeps it. */
    neverAsk: false,
    /** The next save answers when this settles. */
    saving: null as Promise<void> | null,
    /** Saves are refused as busy, as when another save holds the lock: nothing changes. */
    busy: false,
    /** Reads answered so far, to wait for a read that began after a save was answered. */
    served: 0,
    reset(level: Level) {
      server.committed = level;
    },
  };
  const effective = () => limitedLevel(server.committed, server.working);
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/level') {
      const sent = JSON.parse(String(init?.body)) as { level: Level; neverAsk?: boolean };
      const { level } = sent;
      const hold = server.saving;
      server.saving = null;
      if (hold) await hold;
      if (server.busy)
        return Response.json(
          { ok: false, detail: 'Another save is running. Wait for it to finish.' },
          { status: 409 },
        );
      // Like levelRoute: the draft is written first, then committed unless refused.
      server.working = level;
      if (sent.neverAsk !== undefined || level !== 'auto')
        server.neverAsk = level === 'auto' && !!sent.neverAsk;
      if (server.refuse && server.reason)
        return Response.json(
          {
            ok: false,
            detail: [
              'Git or a product hook refused the save. Nothing was committed.',
              server.reason,
            ].join('\n'),
          },
          { status: 409 },
        );
      if (server.refuse)
        return Response.json(
          { ok: false, error: 'Git or a product hook refused the save. Nothing was committed.' },
          { status: 409 },
        );
      server.committed = level;
      if (server.partial)
        return Response.json(
          { ok: false, commit: 'a'.repeat(40), detail: 'index' },
          { status: 409 },
        );
      return Response.json({ ok: true, commit: 'a'.repeat(40) }, { status: 202 });
    }
    if (path !== '/api/studio') return Response.json({});
    if (server.failRead) return Response.json({ error: 'down' }, { status: 500 });
    const rights = server.rights;
    const reads = !rights || rights === 'all' || rights.includes('read:agents');
    const state: StudioState = {
      product: { name: 'Fixture', branch: 'main' },
      agents:
        reads || server.leak
          ? { file: { default: 'claude', work: {}, level: server.working }, found: [] }
          : { file: null, found: [] },
      stack: { state: 'stopped', app: '', admin: '', api: '' },
      runs: {},
      seeds: [],
      ...(server.plan ? { plan: loopFacts().plan } : {}),
      ...(rights ? { viewer: { name: 'Rae', role: 'reviewer', rights } } : {}),
      ...(server.fields && reads
        ? {
            committedLevel: server.committed,
            effectiveLevel: effective(),
            ...(server.neverAsk && { neverAsk: true }),
          }
        : {}),
    };
    const hold = server.stall;
    server.stall = null;
    if (hold) await hold;
    if (server.delay) await new Promise((done) => setTimeout(done, server.delay));
    server.served++;
    return Response.json(state);
  });
  return Object.assign(server, { fetch: fetch as typeof globalThis.fetch, calls: fetch });
}
