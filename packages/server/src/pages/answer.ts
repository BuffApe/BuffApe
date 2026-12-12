// What a page handler answered, checked before it is sent: its status, type, headers and
// redirect. Anything wrong throws, and the door answers its plain 500 instead.
import { validateHeaderName, validateHeaderValue } from 'node:http';
import { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import { encodePagePath } from './patterns.ts';
import type { PageAnswer, PageFile } from './types.ts';

/** The directives every page keeps, whatever policy its handler sets. */
const ENFORCED = ["frame-ancestors 'none'", "base-uri 'none'", "object-src 'none'"];

/**
 * A page's policy unless its handler sets one: its own scripts, styles, images and fonts (docs
 * search runs a same-origin script), forms only to the same site, and `ENFORCED`.
 */
export const PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "form-action 'self'",
  ...ENFORCED,
].join('; ');

const directives = (policy: string) =>
  policy
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d): [string, string] => {
      const [name = '', ...values] = d.split(/\s+/);
      return [name.toLowerCase(), values.join(' ')];
    });

/**
 * A handler's policy merged onto `PAGE_POLICY` directive by directive: each it sets replaces that
 * one, each it doesn't keeps the default, and `ENFORCED` always wins. A comma would start a second
 * policy a browser also applies, so a policy with one is refused.
 */
export function pagePolicy(given?: string): string {
  if (given === undefined) return PAGE_POLICY;
  if (given.includes(',')) throw new Error('page policy refused');
  const forced = new Map(directives(ENFORCED.join('; ')));
  const merged = new Map(directives(PAGE_POLICY));
  for (const [name, value] of directives(given)) if (!forced.has(name)) merged.set(name, value);
  for (const [name, value] of forced) merged.set(name, value);
  return [...merged].map(([name, value]) => (value ? `${name} ${value}` : name)).join('; ');
}

/** The headers a handler may set; any other it names is dropped (a cookie above all). */
export const PAGE_HEADERS: readonly string[] = [
  'cache-control',
  'content-language',
  'content-security-policy',
  'etag',
  'last-modified',
  'link',
  'retry-after',
  'vary',
  'x-robots-tag',
];

/**
 * The types a page may have: HTML, and the sitemap's, feeds' (RSS only at a path ending in `.xml`),
 * `llms.txt`'s, JSON, Markdown only at a path ending in `.md` (docs' Markdown pages), and a piece's
 * own first-party script, only at a path ending in `.js` (docs search's, under the page policy's
 * `script-src 'self'`).
 */
export const PAGE_TYPES = [
  'text/html',
  'application/xml',
  'text/xml',
  'application/rss+xml',
  'application/atom+xml',
  'text/plain',
  'text/markdown',
  'application/json',
  'text/javascript',
] as const;

/** The pictures a page path may answer with (`PageFile`): raster images, never SVG. */
export const PAGE_FILE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
] as const;

/** The headers a file's handler may set. */
const FILE_HEADERS = ['cache-control', 'etag', 'last-modified', 'vary'];

/** A file's own policy: it is a picture, so nothing in it runs or loads, and nothing frames it. */
export const FILE_POLICY = "default-src 'none'; frame-ancestors 'none'; sandbox";

const REDIRECTS = [301, 302, 303, 307, 308];

/**
 * A redirect's `Location`: a path on this site, each part percent-encoded (non-ASCII, spaces,
 * `%`, `?` and `#` included, so it comes back to the same path; a redirect has no query). Never
 * another host: no `//`, no backslash, no control character.
 */
function location(target: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing control characters is the point
  if (!/^\/(?![/\\])[^\\\u0000-\u001f\u007f]*$/.test(target)) throw new Error('redirect refused');
  // A `.` or `..` part would be resolved by the browser: `/.//evil.example` becomes another host.
  if (target.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('redirect refused');
  }
  return encodePagePath(target);
}

/** Send a picture, checked: its type, its few headers, `nosniff` and `FILE_POLICY`. */
function sendFile(reply: FastifyReply, answer: PageFile) {
  if (answer.status !== 200 || !(PAGE_FILE_TYPES as readonly string[]).includes(answer.type)) {
    throw new Error('page file refused');
  }
  for (const [name, value] of Object.entries(answer.headers ?? {})) {
    validateHeaderName(name);
    validateHeaderValue(name, value);
    if (FILE_HEADERS.includes(name.toLowerCase())) reply.header(name.toLowerCase(), value);
  }
  const body =
    answer.file instanceof Uint8Array
      ? Buffer.from(answer.file)
      : Readable.fromWeb(answer.file as never);
  return reply
    .status(200)
    .type(answer.type)
    .header('x-content-type-options', 'nosniff')
    .header('content-security-policy', FILE_POLICY)
    .send(body);
}

/** The types a page may have only at a path with their ending. */
const TYPE_ENDINGS: Readonly<Record<string, string>> = {
  'text/javascript': '.js',
  'text/markdown': '.md',
  'application/rss+xml': '.xml',
};

/**
 * Send what the handler answered for `path`, checked. Throws on a bad status, type, header or
 * redirect, on a script anywhere but a path ending in `.js`, on Markdown anywhere but `.md`, and
 * on an RSS feed anywhere but `.xml`.
 */
export function sendPage(reply: FastifyReply, answer: PageAnswer, path: string) {
  if ('file' in answer) return sendFile(reply, answer);
  if ('redirect' in answer) {
    const status = answer.status ?? 302;
    if (!REDIRECTS.includes(status)) throw new Error('redirect status refused');
    const target = location(answer.redirect);
    validateHeaderValue('location', target);
    return reply.status(status).header('location', target).send();
  }
  const { status, headers = {}, type = 'text/html' } = answer;
  const ok = Number.isInteger(status) && status >= 200 && status < 600;
  if (!ok || (status >= 300 && status < 400) || typeof answer.html !== 'string') {
    throw new Error('page answer refused');
  }
  if (!(PAGE_TYPES as readonly string[]).includes(type)) throw new Error('page type refused');
  const ending = TYPE_ENDINGS[type];
  if (ending && !path.endsWith(ending)) throw new Error('page type refused');
  const kept: [string, string][] = [];
  for (const [name, value] of Object.entries(headers)) {
    validateHeaderName(name);
    validateHeaderValue(name, value);
    const lower = name.toLowerCase();
    if (PAGE_HEADERS.includes(lower)) kept.push([lower, value]);
  }
  for (const [name, value] of kept) {
    reply.header(name, name === 'content-security-policy' ? pagePolicy(value) : value);
  }
  return reply.status(status).type(`${type}; charset=utf-8`).send(answer.html);
}
