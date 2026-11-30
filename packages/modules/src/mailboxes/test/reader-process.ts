import { defineProduct } from '@buffcore/config';
import { startWorker } from '@buffcore/server';
import { testEnv } from '@buffcore/server/testing';
import { buffcoreModules } from '../../index.ts';
import { pause } from '../imap-session.ts';
import { startMailboxReader } from '../supervisor.ts';
import { resolver } from './fixture.ts';
import { FakeImap, factory } from './imap.ts';

const product = defineProduct({
  name: 'mailbox-lock-test',
  buffcore: '0.8.20',
  platforms: ['web'],
  locales: ['en'],
  features: ['mailboxes'],
});
let next: AbortController | undefined;
const modules = buffcoreModules(product).map((module) =>
  module.key === 'mailboxes'
    ? {
        ...module,
        worker: (app: Parameters<typeof startMailboxReader>[0]) =>
          startMailboxReader(app, {
            resolver: resolver(),
            createImap: factory(() => {
              process.send?.('opened');
              return new FakeImap();
            }),
            reconcileWait: async (_ms, signal) => {
              next = new AbortController();
              process.send?.('cycle');
              await pause(60_000, AbortSignal.any([signal, next.signal]));
            },
          }),
      }
    : module,
);
const { stop } = await startWorker({ product, modules }, testEnv({ APE_WORKER_CONCURRENCY: '1' }));
process.on('message', (message) => {
  if (message === 'cycle') next?.abort();
  if (message === 'stop') void stop().finally(() => process.disconnect?.());
});
