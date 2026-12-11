import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { parseAcpLine } from './commands/ui/chat/parse-acp.ts';

const bridge = fileURLToPath(new URL('./commands/ui/chat/acp/bridge.ts', import.meta.url));
const fake = fileURLToPath(new URL('./test/fake-acp-agent.ts', import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), 'acp-bridge-'));
afterAll(() => rmSync(cwd, { recursive: true, force: true }));

function run(specFile: string, prompt: string) {
  return spawnSync(process.execPath, [bridge, specFile], {
    cwd,
    input: prompt,
    encoding: 'utf8',
    timeout: 30_000,
    windowsHide: true,
  });
}

// A real node process and its agent: about 3 to 4.5 s on a loaded Windows host.
describe('the bridge script', { timeout: 20_000 }, () => {
  it('runs a turn end to end through node', () => {
    const spec = join(cwd, 'spec.json');
    writeFileSync(
      spec,
      JSON.stringify({
        agent: 'fake',
        command: process.execPath,
        args: [fake, 'basic'],
        cwd,
        root: cwd,
        session: null,
        images: [],
        mcp: null,
        channel: 'unused',
        hidden: ['.env'],
        authMethod: null,
        minimumProtocol: 1,
      }),
    );
    const result = run(spec, 'Edit a.txt please');
    expect(result.status).toBe(0);
    const events = result.stdout.split('\n').flatMap(parseAcpLine);
    expect(events[0]).toEqual({ kind: 'text', text: 'Hello, world.' });
    expect(events).toContainEqual({ kind: 'file', path: 'a.txt' });
    expect(events.at(-1)).toEqual({ kind: 'done', session: 'fake-session' });
    expect(readFileSync(join(cwd, 'a.txt'), 'utf8')).toBe('new\n');
    const prompt = readFileSync(join(cwd, 'acp-log.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .find((entry) => entry.method === 'session/prompt');
    expect(prompt.params.prompt).toEqual([{ type: 'text', text: 'Edit a.txt please' }]);
  });

  it('refuses a malformed spec', () => {
    const spec = join(cwd, 'bad.json');
    writeFileSync(spec, '{"agent":"fake"}');
    const result = run(spec, '');
    expect(result.status).toBe(2);
    expect(result.stdout.trim()).toBe('{"fail":"protocol"}');
  });
});
