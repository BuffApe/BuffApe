import { Duplex } from 'node:stream';
import type { ImapFlowOptions } from 'imapflow';
import { createImap } from '../imap-client.ts';

export function pipe(
  greeting: Buffer | string | undefined,
  answer?: (line: string) => string | undefined,
  upgrade?: () => void,
) {
  let pending = '';
  const wire: string[] = [];
  const destinations: unknown[] = [];
  const socket = Object.assign(
    new Duplex({
      read() {},
      write(chunk, _encoding, done) {
        pending += chunk.toString();
        while (pending.includes('\r\n')) {
          const end = pending.indexOf('\r\n');
          const line = pending.slice(0, end);
          pending = pending.slice(end + 2);
          wire.push(line);
          const reply = answer?.(line);
          if (reply) this.push(reply);
        }
        done();
      },
    }),
    { setTimeout() {} },
  );
  const build = (options: ImapFlowOptions) =>
    createImap({
      ...options,
      transport: {
        connect(destination, onConnect) {
          destinations.push(destination);
          setImmediate(() => {
            onConnect();
            if (greeting) socket.push(greeting);
          });
          return socket;
        },
        ...(upgrade
          ? {
              upgrade(_socket, _options, ready) {
                upgrade();
                setImmediate(ready);
                return socket;
              },
            }
          : {}),
      },
    });
  return { socket, wire, destinations, build };
}

export function folderReply(line: string, next = 103, capabilities = 'IMAP4rev1') {
  const [tag, command] = line.split(' ');
  if (command === 'CAPABILITY') return `* CAPABILITY ${capabilities}\r\n${tag} OK capability\r\n`;
  if (command === 'LOGIN') return `${tag} OK login\r\n`;
  if (command === 'EXAMINE')
    return `* OK [UIDVALIDITY 1] v\r\n* OK [UIDNEXT ${next}] n\r\n${tag} OK [READ-ONLY] examined\r\n`;
}
