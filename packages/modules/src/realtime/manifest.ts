import { defineModule, type ModuleManifest } from '@buffcore/server';
import { type RealtimeConfig, setRealtimeConfig } from './config.ts';
import { RtSession, SessionLog } from './entities.ts';
import en from './locales/en.ts';
import es from './locales/es.json' with { type: 'json' };
import migrations from './migrations/index.ts';
import { realtimePrivacy } from './privacy.ts';
import { routes } from './routes.ts';
import { socketPlugin } from './socket.ts';
import { endOnWithdrawal } from './withdrawn.ts';

/**
 * The `realtime` feature (REALTIME.md): a ticketed socket per live session at the
 * product's path, typed messages with sequence numbers, the session log and resend on reconnect.
 * The product declares its message types and handlers.
 */
export function realtimeModule(config: RealtimeConfig): ModuleManifest {
  if (config.messages.some((m) => ['hello', 'welcome', 'beat'].includes(m.t)))
    throw new Error('Message types "hello", "welcome" and "beat" belong to BuffCore');
  const manifest = defineModule({
    key: 'realtime',
    description:
      'Live sessions: a socket opened with a single-use ticket, typed messages with sequence numbers, the session log, and resend on reconnect. The product owns what the messages mean.',
    entities: [RtSession, SessionLog],
    migrations,
    routes,
    plugin: socketPlugin(config),
    catalog: { en, es },
    contributes: [...realtimePrivacy, endOnWithdrawal],
  });
  setRealtimeConfig(manifest, config);
  return manifest;
}

/** The bare manifest, for migration tooling. */
export default realtimeModule({ path: '/v1/realtime/ws', messages: [], ticketSeconds: 60 });
