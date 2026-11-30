// `ape jobs`: the dead-letter list, and running one again or dropping it, audited as the CLI;
// with `--json`, one object a tool reads (AI_NATIVE.md).
import { type AuditEntry, defineModule, enqueue } from '@buffcore/server';
import { createTestApp, drainJobs, queuedJobs, type TestApp } from '@buffcore/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { jobsDecide, jobsList } from './commands/jobs.ts';

const audits: AuditEntry[] = [];
const mail = defineModule({
  key: 'mail',
  description: 'A job that fails once and is done, for ape jobs.',
  jobs: [
    {
      name: 'mail.send',
      tries: 1,
      run: async () => {
        throw new Error('The made-up provider refused');
      },
    },
  ],
  hooks: { 'server.audit': async (_ctx, entry) => void audits.push(entry) },
});

describe('ape jobs', () => {
  let t: TestApp;
  const lines: string[] = [];
  const deps = () => ({
    // The command closes what it opens: here, the test's app stays open.
    open: async () => ({ ...t.app, close: async () => undefined }),
    log: (line: string) => void lines.push(line),
  });
  /** What a `--json` run printed, and the exit code it set. */
  async function json(run: () => Promise<void>) {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      await run();
      return { out: JSON.parse(String(write.mock.calls[0]?.[0])), code: process.exitCode };
    } finally {
      write.mockRestore();
      process.exitCode = 0;
    }
  }

  beforeAll(async () => {
    t = await createTestApp({ modules: [mail] });
    await enqueue(t.app.ctx(), 'mail.send', { notificationId: 'n1' }, { key: 'n1' });
    await drainJobs(t.app).catch(() => undefined);
  });
  afterAll(() => t.close());

  it('lists the dead jobs, as words and as JSON', async () => {
    await jobsList({}, deps());
    const [dead] = await queuedJobs(t.app, 'mail.send');
    expect(lines).toEqual([
      expect.stringMatching(new RegExp(`^${dead?.id}  mail.send  1 tries  \\d{4}-`)),
      '    The made-up provider refused',
    ]);
    const { out, code } = await json(() => jobsList({ json: true }, deps()));
    expect(code).toBe(0);
    expect(out).toEqual({
      ok: true,
      jobs: [
        {
          id: dead?.id,
          name: 'mail.send',
          key: 'n1',
          payload: { notificationId: 'n1' },
          attempts: 1,
          lastError: 'The made-up provider refused',
          failedAt: expect.any(String),
          createdAt: expect.any(String),
        },
      ],
    });
  });

  it('runs one again and drops one, audited as the CLI; an unknown ID could not run', async () => {
    const [dead] = await queuedJobs(t.app, 'mail.send');
    const id = dead?.id ?? '';
    const retried = await json(() => jobsDecide('retry', id, { json: true }, deps()));
    expect(retried.out).toMatchObject({
      ok: true,
      action: 'retry',
      job: { id, name: 'mail.send' },
    });
    expect(await queuedJobs(t.app, 'mail.send')).toMatchObject([
      { id, state: 'waiting', attempts: 0 },
    ]);
    await drainJobs(t.app).catch(() => undefined);
    await jobsDecide('drop', id, {}, deps());
    expect(lines.at(-1)).toBe(`Dropped mail.send (${id}).`);
    expect(await queuedJobs(t.app)).toEqual([]);
    expect(audits).toEqual([
      expect.objectContaining({ action: 'ape jobs retry', objectId: id, via: 'cli' }),
      expect.objectContaining({ action: 'ape jobs drop', objectId: id, via: 'cli' }),
    ]);
    const missing = await json(() => jobsDecide('drop', id, { json: true }, deps()));
    expect(missing).toEqual({
      out: {
        ok: false,
        error: `No job with ID ${id} waits in the dead-letter list (ape jobs lists them)`,
      },
      code: 2,
    });
  });
});
