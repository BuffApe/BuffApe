/**
 * A replay ACP agent for the bridge's tests, run by plain Node as
 * `node replay-acp-agent.ts <record.jsonl>`: it plays a turn's record back. Each message the
 * bridge sent (`out`) must arrive again, in order and of the same method; each agent message
 * (`in`) is sent when its turn comes, an answer carrying the live id of the request it answers.
 * A message that doesn't match ends it with exit code 2 and the reason on stderr.
 */
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

interface Message {
  id?: unknown;
  method?: string;
  result?: unknown;
  error?: unknown;
}
interface Entry {
  dir: 'in' | 'out';
  message: Message;
}

const entries = readFileSync(process.argv[2] as string, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line) as Partial<Entry>)
  .filter((entry): entry is Entry => entry.dir === 'in' || entry.dir === 'out');

const waiting: ((message: Message) => void)[] = [];
const arrived: Message[] = [];
createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  const message = JSON.parse(line) as Message;
  const next = waiting.shift();
  if (next) next(message);
  else arrived.push(message);
});
const nextMessage = () =>
  new Promise<Message>((done) => {
    const ready = arrived.shift();
    if (ready) done(ready);
    else waiting.push(done);
  });

const kind = (message: Message) =>
  message.method ? `${message.method}${'id' in message ? '' : ' (notification)'}` : 'answer';

function fail(reason: string): never {
  process.stderr.write(`replay: ${reason}\n`);
  process.exit(2);
}

/** The bridge's ids as recorded, to the ids it uses now. */
const liveIds = new Map<string, unknown>();

async function play() {
  for (const { dir, message } of entries) {
    if (dir === 'out') {
      const live = await nextMessage();
      if (kind(live) !== kind(message)) fail(`expected ${kind(message)}, got ${kind(live)}`);
      if (message.method && 'id' in message) liveIds.set(JSON.stringify(message.id), live.id);
      continue;
    }
    const sent =
      !message.method && 'id' in message
        ? { ...message, id: liveIds.get(JSON.stringify(message.id)) ?? message.id }
        : message;
    process.stdout.write(`${JSON.stringify(sent)}\n`);
  }
}

play().then(
  () => setInterval(() => undefined, 60_000),
  (error: unknown) => fail(String(error)),
);
