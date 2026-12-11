import { randomBytes } from 'node:crypto';
import { chmodSync, rmSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface PermissionCall {
  tool: string;
  input: unknown;
  /** A question's text, shortened by the ACP bridge, for the person's card. */
  excerpt?: string;
}
export interface PermissionAnswer {
  allow: boolean;
  message?: string;
}

const LIMIT = 256 * 1024;

/**
 * One launch's local channel for its permission tool: a named pipe (Windows) or a socket only its
 * owner can open, at an unguessable name that only this launch's arguments carry. It is not an
 * HTTP route, so nothing that reaches the studio's server can answer through it, and it closes
 * with the turn. Each connection is one call; the answer is one JSON line.
 */
export function openPermissionChannel(answer: (call: PermissionCall) => Promise<PermissionAnswer>) {
  const name = `ape-permission-${randomBytes(16).toString('hex')}`;
  const path =
    process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(tmpdir(), `${name}.sock`);
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding('utf8');
    let text = '';
    let asked = false;
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.on('data', (chunk: string) => {
      if (asked) return;
      text += chunk;
      if (text.length > LIMIT) return socket.destroy();
      const end = text.indexOf('\n');
      if (end < 0) return;
      asked = true;
      let call: PermissionCall;
      try {
        const value = JSON.parse(text.slice(0, end)) as Partial<PermissionCall>;
        if (typeof value.tool !== 'string') throw new Error('call');
        call = {
          tool: value.tool,
          input: value.input ?? {},
          ...(typeof value.excerpt === 'string' ? { excerpt: value.excerpt.slice(0, 200) } : {}),
        };
      } catch {
        return socket.end(`${JSON.stringify({ allow: false })}\n`);
      }
      answer(call)
        .catch((): PermissionAnswer => ({ allow: false }))
        .then((reply) => {
          if (!socket.destroyed) socket.end(`${JSON.stringify(reply)}\n`);
        });
    });
  });
  server.on('error', () => server.close());
  server.listen(path, () => {
    if (process.platform !== 'win32') chmodSync(path, 0o600);
  });
  return {
    path,
    close: () => {
      for (const socket of sockets) socket.destroy();
      server.close();
      if (process.platform !== 'win32') rmSync(path, { force: true });
    },
  };
}
