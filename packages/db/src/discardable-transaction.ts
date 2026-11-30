import { AsyncLocalStorage } from 'node:async_hooks';
import type { EntityManager } from '@mikro-orm/postgresql';

type PgPool = Awaited<ReturnType<ReturnType<EntityManager['getConnection']>['getNativeClient']>>;
type ConnectCallback = Parameters<PgPool['connect']>[0];
type PgClient = NonNullable<Parameters<ConnectCallback>[1]>;
type Discard = () => void;

const captureCheckout = new AsyncLocalStorage<(discard: Discard) => void>();

function discardClient(client: PgClient): void {
  const release = client.release;
  // Kysely will still try to release this checkout after rolling back.
  client.release = () => {};
  release(true);
}

/** Follow the exact pool checkout, including when it is served by another transaction's release. */
export function trackPgClients(pool: PgPool): void {
  const checkedOut = new WeakSet<PgClient>();
  pool.on('acquire', (client) => checkedOut.add(client));
  pool.on('release', (_error, client) => checkedOut.delete(client));
  pool.on('connect', (client) => {
    client.once('end', () => {
      if (checkedOut.has(client)) discardClient(client);
    });
  });

  const connect = pool.connect.bind(pool);
  function checkout(): Promise<PgClient>;
  function checkout(callback: ConnectCallback): void;
  function checkout(callback?: ConnectCallback) {
    if (callback) return connect(callback);
    const capture = captureCheckout.getStore();
    const connected = connect();
    if (!capture) return connected;
    return connected.then((client) => {
      const release = client.release;
      capture(() => {
        if (checkedOut.has(client) && client.release === release) discardClient(client);
      });
      return client;
    });
  }
  pool.connect = checkout;
}

/** Run a top-level transaction whose connection can be closed before an abandoned callback rolls back. */
export function discardableTransaction<T>(
  em: EntityManager,
  work: (inside: EntityManager, discard: Discard) => Promise<T>,
): Promise<T> {
  let discard: Discard | undefined;
  return captureCheckout.run(
    (checkedOut) => {
      discard = checkedOut;
    },
    () =>
      em.transactional((inside) => {
        if (!discard) throw new Error('Missing transaction checkout');
        // Work may also use other connections. Only the transaction's checkout is disposable.
        const close = discard;
        return captureCheckout.exit(() => work(inside, close));
      }),
  );
}
