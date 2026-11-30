import type { ChildProcess } from 'node:child_process';
import { createI18n } from '@buffcore/i18n';
import { Redactor } from './ui/redacted-stream.ts';

const en = {
  'dev.exit': '[{name}] {status}.{tail}',
  'dev.exitTail': ' Last output was {output}',
  'dev.exitCode': 'Exit code {code}',
  'dev.exitSignal': 'Signal {signal}',
  'dev.exitUnknown': 'Exit status unknown',
};
const es: typeof en = {
  'dev.exit': '[{name}] {status}.{tail}',
  'dev.exitTail': ' La última salida fue {output}',
  'dev.exitCode': 'Código de salida {code}',
  'dev.exitSignal': 'Señal {signal}',
  'dev.exitUnknown': 'Estado de salida desconocido',
};
const words = createI18n({ catalogs: [{ en, es }] });
const LINES = 10;
const LINE_LENGTH = 200;

/** Use the same redacted streams for live output and the bounded exit line. */
export function watchDevOutput(child: ChildProcess, name: string, hidden: readonly string[]) {
  const tail: string[] = [];
  const add = (lines: string[]) => {
    for (const line of lines.slice(-LINES))
      tail.push(
        line
          .replace(/\r$/, '')
          .replace(/[\r\u2028\u2029]/gu, ' ')
          .slice(-LINE_LENGTH),
      );
    if (tail.length > LINES) tail.splice(0, tail.length - LINES);
  };
  const pipe = (stream: NodeJS.ReadableStream | null, out: NodeJS.WriteStream) => {
    const redactor = new Redactor(hidden);
    let atLineStart = true;
    let pending = '';
    const write = (text: string) => {
      if (!text) return;
      out.write((atLineStart ? `[${name}] ` : '') + text.replace(/\n(?!$)/g, `\n[${name}] `));
      atLineStart = text.endsWith('\n');
      const lines = (pending + text).split('\n');
      pending = (lines.pop() ?? '').slice(-LINE_LENGTH);
      add(lines);
    };
    stream?.on('data', (chunk: Buffer) => write(redactor.write(chunk)));
    stream?.once('end', () => {
      write(redactor.end());
      if (pending) add([pending]);
      if (!atLineStart) out.write('\n');
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  // A failed spawn also closes; the process has no exit code in that case.
  child.on('error', () => {});
  child.once('close', (code, signal) => {
    const locale = /^es(?:[-_.]|$)/i.test(process.env.LC_ALL || process.env.LANG || '')
      ? 'es'
      : 'en';
    const status = signal
      ? words.t(locale, 'dev.exitSignal', { signal })
      : child.pid && code !== null
        ? words.t(locale, 'dev.exitCode', { code: new Intl.NumberFormat(locale).format(code) })
        : words.t(locale, 'dev.exitUnknown');
    const output = tail.join(' | ');
    const recent = output ? words.t(locale, 'dev.exitTail', { output }) : '';
    console.error(words.t(locale, 'dev.exit', { name, status, tail: recent }));
  });
}
