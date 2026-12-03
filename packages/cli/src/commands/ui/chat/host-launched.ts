// A host whose own trusted launcher starts the agent's turns (0.8.44). Such a launcher checks each
// turn's arguments and cannot trust files or a socket the studio's process made, so with this mode
// on the studio launches turns as 0.8.41 did: no per-turn settings file with the limits hook, no
// MCP config with the permission tool, no permission prompt tool and no socket; 0.8.41's modes
// (`acceptEdits`, or `dontAsk` for planning) at every level and its deny rules. The host applies
// the limits. Off unless the host says so:
// `createUiServer({ hostLaunched: true })`, or `APE_HOST_LAUNCHED=1` for a host that starts `ape ui`.
import { existsSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

/** The variable a host that starts `ape ui` sets to `1`. */
export const HOST_LAUNCHED_ENV = 'APE_HOST_LAUNCHED';

/** The product folders whose server a host created in this mode, each with its server's mark. */
const launched = new Map<string, symbol>();
const keyOf = (root: string) => (existsSync(root) ? realpathSync.native(root) : resolve(root));

/**
 * Records a server's choice for its product folder; returns what its close calls. A server created
 * without the mode clears the folder's mark, so the mode never outlives the server that asked.
 */
export function registerHostLaunched(root: string, on: boolean): () => void {
  const key = keyOf(root);
  if (!on) {
    launched.delete(key);
    return () => {};
  }
  const mark = Symbol(key);
  launched.set(key, mark);
  return () => {
    if (launched.get(key) === mark) launched.delete(key);
  };
}

/** The product's turns are started by its host's launcher. */
export const hostLaunched = (root: string) => launched.has(keyOf(root));

/** `ape ui`'s reading of the variable: exactly `1` turns the mode on. */
export const hostLaunchedEnv = (env: NodeJS.ProcessEnv = process.env) =>
  env[HOST_LAUNCHED_ENV] === '1';
