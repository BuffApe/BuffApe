// The worker process subscriber-crash.test.ts starts, and kills: the events package and the crash
// package, on the test's database (`DATABASE_URL`), with the made-up service in `CRASH_DIR`.
import { randomBytes } from 'node:crypto';
import { defineProduct } from '@buffcore/config';
import { BUFFCORE_VERSION, startWorker } from '@buffcore/server';
import { testEnv } from '@buffcore/server/testing';
import events from '../manifest.ts';
import { crashModule } from './crash-module.ts';

const product = defineProduct({
  name: 'crash',
  buffcore: BUFFCORE_VERSION,
  platforms: ['web'],
  locales: ['en'],
  features: [],
});
const modules = [events, crashModule(process.env.CRASH_DIR ?? '.')];
const env = testEnv({ APE_WORKER_CONCURRENCY: '1' });
env.APE_REDIS_PREFIX =
  process.env.CRASH_REDIS_PREFIX ??
  `${env.APE_REDIS_PREFIX ?? ''}test:${randomBytes(4).toString('hex')}:`;
await startWorker({ product, modules }, env);
