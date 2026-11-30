import { Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';

interface Span {
  start: number;
  end: number;
}

/** Cover every occurrence in the original text, then replace overlapping or touching spans once. */
// Accepted limit: hidden values are a product's own settings; sets of long nested repeats do not occur.
export function redactOutput(
  text: string,
  values: readonly string[],
  boundary = text.length,
  covered = -1,
): { text: string; covered: number } {
  // A nonnegative covered prefix continues a marker already emitted by the stream.
  const spans: Span[] = covered < 0 ? [] : [{ start: 0, end: covered }];
  for (const value of values) {
    if (!value.trim()) continue;
    for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1))
      spans.push({ start: at, end: at + value.length });
  }
  spans.sort((a, b) => a.start - b.start);
  const merged: Span[] = [];
  for (const span of spans) {
    const previous = merged.at(-1);
    if (previous && span.start <= previous.end) previous.end = Math.max(previous.end, span.end);
    else merged.push(span);
  }
  let safe = '';
  let offset = 0;
  let retained = -1;
  for (const span of merged) {
    if (span.start > boundary) break;
    safe += text.slice(offset, span.start);
    if (span.start !== 0 || covered < 0) safe += '[redacted]';
    offset = span.end;
    retained = span.end >= boundary ? span.end - boundary : -1;
  }
  return { text: safe + text.slice(offset, boundary), covered: retained };
}

/** Only a proper-prefix suffix is kept as raw text; an open redaction keeps its covered length. */
export class Redactor {
  private readonly decoder = new StringDecoder('utf8');
  private readonly values: readonly string[];
  private pending = '';
  private covered = -1;
  constructor(values: readonly string[]) {
    this.values = [...new Set(values.filter((value) => value.trim() !== ''))];
  }
  write(chunk: Buffer): string {
    this.pending += this.decoder.write(chunk);
    return this.drain(false);
  }
  end(): string {
    this.pending += this.decoder.end();
    return this.drain(true);
  }
  private drain(last: boolean): string {
    // Pending text -> (emit up to, hold from), P = start of its longest proper-prefix suffix:
    // no suffix or end span -> (end, end); suffix alone -> (P, P);
    // merged span [a,b] meets P or the end -> (a, a); end() -> (end, nothing).
    // Compact a held span by emitting its marker once and keeping only the raw suffix at P
    // plus its covered prefix length. Zero keeps adjacent matches joined. Even an unlimited
    // chain of overlaps therefore holds fewer raw characters than the longest hidden value.
    const boundary = last ? this.pending.length : this.boundary();
    const result = redactOutput(this.pending, this.values, boundary, this.covered);
    this.pending = this.pending.slice(boundary);
    this.covered = last ? -1 : result.covered;
    return result.text;
  }
  private boundary(): number {
    let retained = 0;
    for (const value of this.values) {
      for (let size = Math.min(value.length - 1, this.pending.length); size > retained; size--) {
        if (this.pending.endsWith(value.slice(0, size))) {
          retained = size;
          break;
        }
      }
    }
    return this.pending.length - retained;
  }
}

export function redactedStream(values: readonly string[]): Transform {
  const redactor = new Redactor(values);
  return new Transform({
    transform(chunk: Buffer, _encoding, next) {
      next(null, redactor.write(chunk));
    },
    flush(next) {
      next(null, redactor.end());
    },
  });
}
