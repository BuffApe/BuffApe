import { type Client, uuidv7 } from './client.ts';

type Props = Record<string, string | number | boolean>;

export interface TrackerOptions {
  client: Client;
  /** The app's identity on every event. */
  app: { surface: string; version: string; platform: 'web' | 'ios' | 'android' | 'admin' | 'site' };
  getLocale: () => string;
  /** How long to wait before sending a partial batch. */
  flushMs?: number;
}

/**
 * `track(name, props)`: events are batched (20 or 5 seconds), sent to `/v1/events`, and kept for
 * a retry if sending fails. Props are IDs, enums, numbers and booleans; never free text.
 */
export function createTracker({ client, app, getLocale, flushMs = 5000 }: TrackerOptions) {
  let queue: Record<string, unknown>[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function flush(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (queue.length === 0) return;
    const batch = queue.slice(0, 100);
    queue = queue.slice(100);
    try {
      await client.request('POST', '/v1/events', { events: batch });
    } catch {
      queue = [...batch, ...queue].slice(0, 500);
    }
  }

  return {
    track(
      name: string,
      props: Props = {},
      ids: { profileId?: string; sessionId?: string; deviceId?: string } = {},
    ) {
      queue.push({
        id: uuidv7(),
        name,
        at: new Date().toISOString(),
        app: { ...app, locale: getLocale() },
        props,
        ...ids,
      });
      if (queue.length >= 20) void flush();
      else timer ??= setTimeout(() => void flush(), flushMs);
    },
    flush,
  };
}
