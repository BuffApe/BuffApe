import type { ChildProcess } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { type CommandSpec, jsonOf, commandT as t } from './commands.ts';
import { Redactor } from './redacted-stream.ts';
import { snapshotProgress } from './snapshot-progress.ts';

interface Output {
  stdout: string;
  stderr: string;
  settled: boolean;
  limited?: string;
  failure?: 'timeout' | 'output';
}
interface Callbacks {
  complete: (code: number, json: string, output: string, failure?: 'timeout' | 'output') => void;
  /**
   * The signal the child closed with, whoever sent it (the system, a person, or a stop the studio
   * asked for), reported before `complete`. A caller that must tell them apart checks its own stop.
   */
  signalled?: ((signal: string) => void) | undefined;
  end?: (() => void) | undefined;
  progress: (output: string) => void;
  kill: (child: ChildProcess) => void;
}

function collect(
  child: ChildProcess,
  json: boolean,
  output: Output,
  progress: (chunk: string) => void,
  out: Redactor,
  err: Redactor,
  accept: (chunk: Buffer) => boolean,
  decoder: StringDecoder,
) {
  child.stdout?.on('data', (chunk: Buffer) => {
    if (output.settled) return;
    if (!accept(chunk)) return;
    if (json) output.stdout += decoder.write(chunk);
    const text = json ? '' : out.write(chunk);
    output.stderr += text;
    progress(text);
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    if (output.settled) return;
    if (!accept(chunk)) return;
    const text = err.write(chunk);
    output.stderr += text;
    progress(text);
  });
}

function safeJson(text: string, redact: (text: string) => string): string {
  try {
    // Redact string values without turning a numeric environment flag into invalid JSON.
    const json = jsonOf(text);
    if (!json) return redact(text);
    return JSON.stringify(json, (_key, value: unknown) =>
      typeof value === 'string' ? redact(value) : value,
    );
  } catch {
    return redact(text);
  }
}

/** Progress and final output are redacted before they are published. */
export function watchCommand(
  child: ChildProcess,
  spec: CommandSpec,
  callbacks: Callbacks,
  redact?: (text: string) => string,
  signal?: AbortSignal,
  hidden: readonly string[] = [],
  wholeCapture = false,
): void {
  const out = new Redactor(hidden);
  const err = new Redactor(hidden);
  const decoder = new StringDecoder('utf8');
  const output: Output = { stdout: '', stderr: '', settled: false };
  const scenes = spec.onSnapshotProgress && snapshotProgress(spec.onSnapshotProgress);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const { publish, done, cancel } = lifecycle(
    child,
    spec,
    callbacks,
    output,
    out,
    err,
    decoder,
    redact,
    signal,
    () => clearTimeout(timer),
  );
  const budget = outputBudget(spec, output, cancel);
  timer = budget.timer;
  collect(
    child,
    spec.json,
    output,
    (chunk) => {
      scenes?.(chunk);
      if (!wholeCapture) output.stderr = output.stderr.split('\n').slice(-60).join('\n');
      callbacks.progress(output.stderr);
    },
    out,
    err,
    budget.accept,
    decoder,
  );
  watchEnd(child, output, publish, done, err, spec, callbacks.signalled);
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
}

function outputBudget(spec: CommandSpec, output: Output, cancel: () => void) {
  let bytes = 0;
  const limit = (key: 'timeout' | 'output') => {
    if (output.settled || output.limited) return;
    output.limited = t(`ui.snapshot.${key}`, { minutes: (spec.limits?.timeoutMs ?? 0) / 60_000 });
    output.failure = key;
    output.stdout = '';
    cancel();
  };
  const accept = (chunk: Buffer) => {
    bytes += Buffer.byteLength(chunk);
    if (spec.limits && bytes > spec.limits.maxOutputBytes) {
      limit('output');
      return false;
    }
    return !output.settled;
  };
  return {
    accept,
    timer: spec.limits ? setTimeout(() => limit('timeout'), spec.limits.timeoutMs) : undefined,
  };
}

function watchEnd(
  child: ChildProcess,
  output: Output,
  publish: (code: number) => void,
  done: (code: number, reason?: string) => void,
  err: Redactor,
  spec: CommandSpec,
  signalled?: (signal: string) => void,
): void {
  child.once('error', (error) => {
    if (output.settled) return;
    output.stderr += err.write(Buffer.from(error.message));
    // Report the error now; a release still owns its lock until the child actually closes.
    publish(127);
  });
  child.once('close', (code, signal) => {
    if (signal) signalled?.(signal);
    const reason =
      spec.args[0] === 'prototype' && spec.args[1] === 'snapshot'
        ? signal
          ? t('ui.snapshot.signal', { signal })
          : t('ui.snapshot.exit', { code: code ?? 1 })
        : undefined;
    done(code ?? 1, reason);
  });
}

function lifecycle(
  child: ChildProcess,
  spec: CommandSpec,
  callbacks: Callbacks,
  output: Output,
  out: Redactor,
  err: Redactor,
  decoder: StringDecoder,
  redact?: (text: string) => string,
  signal?: AbortSignal,
  cleanup = () => {},
) {
  const publish = (code: number) => {
    const safe = redact ?? ((text: string) => text);
    callbacks.complete(
      code,
      !output.limited && spec.json ? safeJson(output.stdout, safe) : '',
      output.stderr,
      ...(output.failure ? ([output.failure] as const) : []),
    );
  };
  const done = (code: number, reason?: string) => {
    if (output.settled) return;
    output.settled = true;
    cleanup();
    if (spec.json && !output.limited) output.stdout += decoder.end();
    output.stderr += out.end() + err.end();
    const aborted =
      signal?.aborted && typeof signal.reason === 'string' ? signal.reason : undefined;
    const notice = output.limited ?? aborted ?? reason;
    if (notice) output.stderr += `\n${notice}`;
    signal?.removeEventListener('abort', cancel);
    try {
      publish(code);
    } finally {
      callbacks.end?.();
    }
  };
  const cancel = () => {
    if (output.settled) return;
    try {
      callbacks.kill(child);
      // Keep the run busy until close: only then can its parent remove partial files.
      if (!spec.snapshotRunId) done(1);
    } catch (error) {
      done(1, String(error));
    }
  };
  return { publish, done, cancel };
}
