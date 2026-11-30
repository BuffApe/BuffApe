import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const root = resolve('../..');
// This census names each actual output boundary. Removing its call must fail even if another
// boundary currently masks the same secret. --no-index also checks the new, uncommitted module.
const sinks = [
  ['chat/turn-selection.ts', 'const launchId = newLaunchId()'],
  ['chat/prompt.ts', 'text: scrubLaunchIds(text)'],
  ['chat/prompt.ts', 'message: scrubLaunchIds(message)'],
  ['chat/prompt.ts', 'super(scrubLaunchIds(message))'],
  ['chat/prompt.ts', 'return scrubLaunchIds(error'],
  ['chat/launch-input.ts', 'scrubLaunchIds(context)'],
  ['chat/store.ts', 'persistedChatSchema.parse(JSON.parse(scrubLaunchIds(text)))'],
  ['chat/store.ts', 'scrubLaunchIds(JSON.stringify(chat))'],
  ['chat/store.ts', 'diagnosticEvent(scrubLaunchIds(line))'],
  ['chat/store.ts', 'text: scrubLaunchIds(text)'],
  ['chat/store.ts', 'diagnosticDetail(scrubLaunchIds(detail))'],
  ['chat/stream.ts', 'scrubLaunchIds(JSON.stringify(raw))'],
  ['chat/stream.ts', 'scrubLaunchIds([this.result.error, text]'],
  ['chat/stream.ts', 'scrubLaunchIds([this.result.detail, text]'],
  ['chat/detail.ts', 'scrubLaunchIds(raw)'],
  ['server.ts', 'res.end(scrubLaunchIds(body))'],
  ['studio-state.ts', 'scrubLaunchIds(JSON.stringify(state))'],
  ['../who.ts', 'scrubLaunchIds(JSON.stringify(result))'],
] as const;

it.each(sinks)('%s keeps the central scrubber at its output boundary: %s', (file, call) => {
  const path = `packages/cli/src/commands/ui/${file}`;
  const found = execFileSync('git', ['grep', '--no-index', '-n', '-F', '-e', call, '--', path], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    stdio: 'pipe',
  });
  expect(found).toContain(call);
});

it('has one message-append owner, so a new direct writer cannot bypass scrubbing', () => {
  const found = execFileSync(
    'git',
    [
      'grep',
      '--no-index',
      '-l',
      '-F',
      'chat.messages.push(',
      '--',
      'packages/cli/src/commands/ui/chat',
    ],
    {
      cwd: root,
      encoding: 'utf8',
      windowsHide: true,
    },
  )
    .trim()
    .split(/\r?\n/);
  expect(found).toEqual(['packages/cli/src/commands/ui/chat/store.ts']);
});
