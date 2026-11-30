import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineMigration } from '@buffcore/db';
import { defineModule, type ModuleManifest } from '@buffcore/server';
import type { EventDelivery } from '../service.ts';

// For subscriber-crash.test.ts: a package whose subscriber writes a row (a database effect) and
// asks a made-up outside service for something under `ctx.job.key` (an outside effect). Its first
// try hangs once both are done, so the test can kill the worker in the middle of the job.

/**
 * The made-up outside service, in `dir`: like a mail provider with idempotency keys, it makes one
 * effect per key, however often it is asked.
 */
export function send(dir: string, key: string): void {
  try {
    writeFileSync(join(dir, `sent-${key}`), '', { flag: 'wx' });
  } catch (error) {
    if ((error as { code?: string }).code === 'EEXIST') return;
    throw error;
  }
  appendFileSync(join(dir, 'sent.log'), `${key}\n`);
}

/** The lines of one of the files in `dir`; none when it isn't there. */
export const linesOf = (dir: string, file: string): string[] =>
  existsSync(join(dir, file))
    ? readFileSync(join(dir, file), 'utf8').split('\n').filter(Boolean)
    : [];

export function crashModule(dir: string): ModuleManifest {
  return defineModule({
    key: 'crash',
    description: 'A subscriber with a database effect and an outside one, for the crash test.',
    migrations: [
      defineMigration({
        name: '0001-effects',
        up: 'create table "crash_effects" ("job_key" text not null, "thing_id" text not null);',
        down: 'drop table if exists "crash_effects";',
      }),
    ],
    events: { thing_done: { subject: 'thing' } },
    jobs: [
      {
        name: 'crash.on_done',
        on: 'thing_done',
        async run(payload, ctx) {
          const key = ctx.job?.key ?? '';
          const { subject } = payload as EventDelivery;
          appendFileSync(join(dir, 'runs.log'), `${key}\n`);
          await ctx.em.execute('insert into crash_effects (job_key, thing_id) values (?, ?)', [
            key,
            subject?.id,
          ]);
          send(dir, key);
          if (existsSync(join(dir, 'hung'))) return;
          writeFileSync(join(dir, 'hung'), '');
          await new Promise(() => undefined); // until the test kills this worker
        },
      },
    ],
  });
}
