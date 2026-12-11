/**
 * The ACP bridge, run by plain Node for one studio turn as `node bridge.ts <spec-file>`: the
 * prompt on stdin, one bridge line per update on stdout (`lines.ts`), and the exit code the
 * turn's. A stop (SIGINT or SIGTERM, any number of times) or the studio's going ends the turn
 * through its stop sequence, so the agent never outlives the bridge's turn.
 */
import { readFileSync } from 'node:fs';
import { keepLeftover, type LeftoverFile } from './leftovers.ts';
import { lineText } from './lines.ts';
import { parentCheck } from './parent.ts';
import { readSpec } from './spec.ts';
import { runAcpTurn } from './turn.ts';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

function readSpecFile(path: string | undefined) {
  try {
    return path ? readSpec(readFileSync(path, 'utf8')) : null;
  } catch {
    return null;
  }
}

const PARENT_POLL = 1000;

async function main(): Promise<number> {
  const spec = readSpecFile(process.argv[2]);
  if (!spec) {
    process.stdout.write(`${lineText({ fail: 'protocol' })}\n`);
    return 2;
  }
  const stop = new AbortController();
  // Every signal, not once: a second one must not kill the bridge partway through the stop.
  process.on('SIGINT', () => stop.abort());
  process.on('SIGTERM', () => stop.abort());
  const parentGone = parentCheck(process.ppid);
  let checking = false;
  setInterval(() => {
    if (checking) return;
    checking = true;
    void parentGone()
      .then((gone) => gone && stop.abort())
      .finally(() => {
        checking = false;
      });
  }, PARENT_POLL).unref();
  const prompt = await readStdin();
  let leftover: LeftoverFile | null = null;
  // Kept when the last process list failed, so the studio's reap still finds what was noted.
  let unreaped = false;
  try {
    return await runAcpTurn(spec, prompt, {
      write: (line) => process.stdout.write(`${line}\n`),
      signal: stop.signal,
      env: process.env,
      started: (pid) => {
        leftover = keepLeftover(pid);
      },
      noted: (agent, descendants) => leftover?.note(agent, descendants),
      unreaped: () => {
        unreaped = true;
      },
    });
  } finally {
    if (!unreaped) (leftover as LeftoverFile | null)?.remove();
  }
}

main().then(
  (code) => process.stdout.write('', () => process.exit(code)),
  () => process.stdout.write(`${lineText({ fail: 'crashed' })}\n`, () => process.exit(1)),
);
