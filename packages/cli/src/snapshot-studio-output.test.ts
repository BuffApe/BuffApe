import type { ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { watchCommand } from './commands/ui/command-output.ts';

afterEach(() => {
  vi.useRealTimers();
});

function observe(
  options: {
    signal?: AbortSignal;
    limits?: { timeoutMs: number; maxOutputBytes: number };
    json?: boolean;
    hidden?: readonly string[];
    redact?: (text: string) => string;
  } = {},
) {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  });
  const callbacks = { complete: vi.fn(), progress: vi.fn(), end: vi.fn(), kill: vi.fn() };
  watchCommand(
    child as unknown as ChildProcess,
    {
      program: 'ape',
      args: ['prototype', 'snapshot', '--json'],
      json: options.json ?? false,
      snapshotRunId: 'fixture-run',
      limits: options.limits,
    },
    callbacks,
    options.redact,
    options.signal,
    options.hidden ?? ['fixture-secret'],
  );
  return { child, ...callbacks };
}

it.each(['é', '🐒'])('decodes JSON stdout before redacting a split %s secret', (character) => {
  const secret = `private-${character}-value`;
  const bytes = Buffer.from(JSON.stringify({ value: secret, label: character }));
  for (let split = 1; split < bytes.length; split++) {
    const f = observe({
      json: true,
      hidden: [secret],
      redact: (text) => text.replaceAll(secret, '[redacted]'),
    });
    f.child.stdout.write(bytes.subarray(0, split));
    f.child.stdout.write(bytes.subarray(split));
    f.child.emit('close', 0, null);
    expect(f.complete.mock.lastCall?.[1], `byte split ${split}`).toBe(
      JSON.stringify({ value: '[redacted]', label: character }),
    );
  }
});

it('preserves split UTF-8 JSON stdout with no hidden values', () => {
  const f = observe({ json: true, hidden: [] });
  for (const byte of Buffer.from('{"label":"é🐒"}')) f.child.stdout.write(Buffer.from([byte]));
  f.child.emit('close', 0, null);
  expect(f.complete.mock.lastCall?.[1]).toBe('{"label":"é🐒"}');
});

it('flushes an incomplete JSON stdout character when the child closes', () => {
  const f = observe({ json: true, hidden: [] });
  f.child.stdout.write(Buffer.from([0xc3]));
  f.child.stdout.write(Buffer.from([0xa9, 0xc3]));
  f.child.emit('close', 0, null);
  expect(f.complete.mock.lastCall?.[1]).toBe('é\ufffd');
});

it.each(['stdout', 'stderr'] as const)(
  'redacts the longer secret in byte-split %s while preserving six spaces',
  (stream) => {
    const f = observe({ hidden: ['abc', 'abcdef', '      '] });
    for (const byte of Buffer.from('before      abcdef/abc after'))
      f.child[stream].write(Buffer.from([byte]));
    expect(f.progress.mock.lastCall?.[0]).toBe('before      [redacted]/[redacted] after');
    f.child.emit('close', 0, null);
    expect(f.complete).toHaveBeenCalledExactlyOnceWith(
      0,
      '',
      'before      [redacted]/[redacted] after\nSnapshot child exited with code 0.',
    );
  },
);

it('shows ordinary partial lines promptly and hides only an actual possible secret prefix', () => {
  const f = observe();
  f.child.stdout.write('Rendering sec');
  expect(f.progress.mock.lastCall?.[0]).toBe('Rendering sec');
  f.child.stdout.write('ond scene; token=fixt');
  expect(f.progress.mock.lastCall?.[0]).toBe('Rendering second scene; token=');
  f.child.stdout.write('ure-secret; still running');
  expect(f.progress.mock.lastCall?.[0]).toBe(
    'Rendering second scene; token=[redacted]; still running',
  );
  expect(f.complete).not.toHaveBeenCalled();
  f.child.emit('close', 1, null);
});

it('shows the Linux fixture progress line promptly when /dev/null is a hidden value', () => {
  const f = observe({ json: true, hidden: ['/dev/null'] });
  f.child.stderr.write('Rendering second scene\n');
  expect(f.progress.mock.lastCall?.[0]).toBe('Rendering second scene\n');
  expect(f.complete).not.toHaveBeenCalled();
  f.child.emit('exit', 1, null);
  f.child.stderr.end();
  f.child.emit('close', 1, null);
  expect(f.complete.mock.lastCall?.[2]).toBe(
    'Rendering second scene\n\nSnapshot child exited with code 1.',
  );
});

it.each(['stdout', 'stderr'] as const)(
  'drains late %s and its secret suffix before the exit reason',
  (stream) => {
    const f = observe();
    f.child[stream].write('Rendering home; token=fixt');
    f.child.emit('exit', 1, null);
    expect(f.complete).not.toHaveBeenCalled();
    f.child[stream].end('ure-secret; final fi');
    expect(f.progress.mock.lastCall?.[0]).not.toContain('fixture-secret');
    f.child.emit('close', 1, null);
    expect(f.complete).toHaveBeenCalledExactlyOnceWith(
      1,
      '',
      'Rendering home; token=[redacted]; final fi\nSnapshot child exited with code 1.',
    );
    expect(f.end).toHaveBeenCalledOnce();
  },
);

it('keeps JSON separate and flushes the final diagnostic before a signal reason', () => {
  const f = observe({ json: true });
  f.child.stdout.write('{"ok":');
  f.child.stderr.write('Rendering home in light and dark');
  f.child.emit('exit', null, 'SIGTERM');
  expect(f.complete).not.toHaveBeenCalled();
  f.child.stdout.end('false}');
  f.child.stderr.end(' mode... fi');
  f.child.emit('close', null, 'SIGTERM');
  expect(f.complete).toHaveBeenCalledExactlyOnceWith(
    1,
    '{"ok":false}',
    'Rendering home in light and dark mode... fi\nSnapshot child stopped with signal SIGTERM.',
  );
});

it('places an explicit stop reason after output delivered between exit and close', () => {
  const controller = new AbortController();
  const f = observe({ signal: controller.signal });
  f.child.stderr.write('Rendering home in light and dark');
  controller.abort('Stopped by fixture');
  expect(f.kill).toHaveBeenCalledOnce();
  expect(f.complete).not.toHaveBeenCalled();
  f.child.emit('exit', null, 'SIGTERM');
  f.child.stderr.end(' mode... fi');
  f.child.emit('close', null, 'SIGTERM');
  expect(f.complete.mock.lastCall?.[2]).toBe(
    'Rendering home in light and dark mode... fi\nStopped by fixture',
  );
});

it('drains within the output cap after a timeout and appends the timeout reason last', async () => {
  vi.useFakeTimers();
  const f = observe({ limits: { timeoutMs: 60_000, maxOutputBytes: 4096 } });
  f.child.stderr.write('Rendering home in light and dark');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(f.kill).toHaveBeenCalledOnce();
  expect(f.complete).not.toHaveBeenCalled();
  f.child.emit('exit', null, 'SIGTERM');
  f.child.stderr.end(' mode... fi');
  f.child.emit('close', null, 'SIGTERM');
  expect(f.complete.mock.lastCall?.[2]).toBe(
    'Rendering home in light and dark mode... fi\nSnapshot exceeded its 1 minute time limit and was terminated. No passing proof was recorded.',
  );
});

it('redacts a fixture secret a server printed, in the sentence a worktree run fails with', () => {
  // The run reads no server output; the CLI's sentence names the server and its exit code. A
  // secret that reached the child's output anyway is hidden before the studio keeps any of it.
  const f = observe({ json: true });
  f.child.stderr.write('The admin server ended (exit code 1): fixt');
  f.child.stderr.write('ure-secret\n');
  f.child.stdout.write('{"ok":false}');
  f.child.emit('close', 1, null);
  expect(f.complete).toHaveBeenCalledOnce();
  const [, , output] = f.complete.mock.lastCall as [number, string, string];
  expect(output).toContain('The admin server ended (exit code 1): [redacted]');
  expect(output).not.toContain('fixture-secret');
});
