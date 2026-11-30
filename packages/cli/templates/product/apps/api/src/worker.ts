import { coreEnvSchema, defineEnv } from '@buffcore/config';
import { startWorker } from '@buffcore/server';
import composition from './app.ts';

/** The worker: runs the jobs the modules declare, queued with `enqueue(ctx, name, payload)`. */
const env = defineEnv(coreEnvSchema);
await startWorker(composition, env);
