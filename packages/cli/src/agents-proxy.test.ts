// The generated allowlist proxy (`infra/agent/proxy.mjs`), run for real: a client that resets,
// refused or mid-tunnel, ends only its own connection, and the proxy goes on serving the next one.
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type AddressInfo, connect, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { proxyFile } from './commands/agents/container.ts';

const dir = mkdtempSync(join(tmpdir(), 'ape-proxy-'));
let proxy: ChildProcess;
let port: number;
let echo: Server;

/** The generated file, changed only to listen on a free port and to treat this computer as one allowed host. */
function testedProxy(upstream: number): string {
  const swaps: [string, string][] = [
    ['const ALLOWED = new Set([', "const ALLOWED = new Set([\n  '127.0.0.1',"],
    ['connect(443, host,', `connect(${upstream}, host,`],
    [
      'proxy.listen(3128);',
      "proxy.listen(0, '127.0.0.1', () => console.log('listening', proxy.address().port));",
    ],
  ];
  return swaps.reduce((text, [from, to]) => {
    expect(text, from).toContain(from);
    return text.replace(from, to);
  }, proxyFile());
}

beforeAll(async () => {
  // This computer's stand-in for an allowed host's port 443: it echoes what it gets.
  echo = createServer((socket) => {
    socket.on('error', () => socket.destroy());
    socket.pipe(socket);
  });
  await new Promise<void>((done) => echo.listen(0, '127.0.0.1', done));
  writeFileSync(join(dir, 'proxy.mjs'), testedProxy((echo.address() as AddressInfo).port));
  proxy = spawn(process.execPath, [join(dir, 'proxy.mjs')], { stdio: ['ignore', 'pipe', 'pipe'] });
  port = await new Promise((done, failed) => {
    let out = '';
    proxy.stdout?.on('data', (chunk) => {
      out += chunk;
      const listening = /listening (\d+)/.exec(out);
      if (listening) done(Number(listening[1]));
    });
    proxy.once('exit', (code) => failed(new Error(`the proxy exited (${code}) before listening`)));
  });
});

afterAll(async () => {
  proxy?.kill();
  await new Promise((done) => echo?.close(done));
  rmSync(dir, { recursive: true, force: true });
});

/** A `CONNECT` through the proxy: the client socket and the proxy's first answer. */
function open(target: string): Promise<{ socket: Socket; answer: string }> {
  return new Promise((done, failed) => {
    const socket = connect(port, '127.0.0.1', () =>
      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`),
    );
    socket.once('data', (chunk) => done({ socket, answer: String(chunk) }));
    socket.once('error', failed);
  });
}

/** Words sent through a tunnel come back from the echo. */
async function roundTrip(socket: Socket, words: string): Promise<string> {
  const back = new Promise<string>((done) => socket.once('data', (chunk) => done(String(chunk))));
  socket.write(words);
  return back;
}

const running = () => proxy.exitCode === null && proxy.signalCode === null;

describe('the allowlist proxy', () => {
  it('outlives a refused client that resets, and tunnels the next client', async () => {
    const refused = await open('mcp-proxy.anthropic.com:443');
    expect(refused.answer).toMatch(/^HTTP\/1\.1 403 /);
    refused.socket.resetAndDestroy();
    await sleep(300);
    expect(running()).toBe(true);
    const next = await open('127.0.0.1:443');
    expect(next.answer).toMatch(/^HTTP\/1\.1 200 /);
    expect(await roundTrip(next.socket, 'still here')).toBe('still here');
    next.socket.destroy();
  });

  it('outlives a client that resets mid-tunnel, and tunnels the next client', async () => {
    const first = await open('127.0.0.1:443');
    expect(await roundTrip(first.socket, 'first')).toBe('first');
    first.socket.resetAndDestroy();
    await sleep(300);
    expect(running()).toBe(true);
    const next = await open('127.0.0.1:443');
    expect(await roundTrip(next.socket, 'second')).toBe('second');
    next.socket.destroy();
  });
});
