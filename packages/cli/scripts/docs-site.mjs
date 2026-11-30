// Build-time only; no server or published CLI code. README.md becomes index.html/index.md.
// Omit docs/direction, docs/plans, INBOX.md, PROGRESS.md, FOUNDATION_PLAN.md,
// *.internal.md and files whose first line is <!-- internal -->. No front matter needed.
// Existing repository files outside the site render as text; missing local links fail.
// Use an empty output folder outside the repository. --refresh-llms updates only root llms.txt.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Marked } from 'marked';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const omitted = new Set(['direction', 'plans', 'INBOX.md', 'PROGRESS.md', 'FOUNDATION_PLAN.md']);
const generatedHeading = '## Pages';
const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const inside = (root, path) => {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
};
const outputPath = (source) =>
  source === 'README.md' ? 'index.html' : source.replace(/\.md$/, '.html');

function docPaths(root, folder = 'docs') {
  return readdirSync(join(root, folder), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((entry) => {
      if (omitted.has(entry.name) || entry.isSymbolicLink()) return [];
      const path = `${folder}/${entry.name}`;
      if (entry.isDirectory()) return docPaths(root, path);
      return entry.name.endsWith('.md') && !entry.name.endsWith('.internal.md') ? [path] : [];
    });
}

function pagesFrom(root) {
  return ['README.md', ...docPaths(root)].flatMap((source) => {
    const bytes = readFileSync(join(root, source));
    const markdown = bytes.toString('utf8');
    if (markdown.split(/\r?\n/, 1)[0] === '<!-- internal -->') return [];
    const title = markdown.match(/^# (.+)$/m)?.[1]?.trim() ?? source;
    return [{ source, bytes, markdown, title, html: outputPath(source) }];
  });
}

function indexFrom(root, pages) {
  const current = readFileSync(join(root, 'llms.txt'), 'utf8');
  // Preserve the original introduction and exact commands; replace the hand-written index once.
  const boundary = /^## (?:Working on a product|Pages)\r?$/m.exec(current);
  if (!boundary) throw new Error('llms.txt: missing index heading (## Pages)');
  const opening = current.slice(0, boundary.index);
  const lines = pages.map((page) => `- [${page.title}](${page.html.replace(/\.html$/, '.md')})`);
  return `${opening}${generatedHeading}\n\n${lines.join('\n')}\n`;
}

export function generatedLlms(root = repository) {
  return indexFrom(root, pagesFrom(root));
}

function localLink(root, page, href, pages) {
  if (!href || /^(?:[a-z][\w+.-]*:|\/\/|#|\?)/i.test(href)) return href;
  const [, pathname, suffix] = /^([^?#]*)(.*)$/.exec(href);
  const decoded = decodeURIComponent(pathname);
  const source = posix.normalize(
    decoded.startsWith('/') ? decoded.slice(1) : posix.join(posix.dirname(page.source), decoded),
  );
  if (source === 'llms.txt' || source === 'llms-full.txt') {
    return `${posix.relative(posix.dirname(page.html), source)}${suffix}`;
  }
  const target = resolve(root, source);
  if (!inside(root, target) || !existsSync(target)) {
    throw new Error(`${page.source}: missing local link ${href}`);
  }
  const found = pages.find((candidate) => candidate.source === source);
  if (!found) return null;
  return `${posix
    .relative(posix.dirname(page.html), found.html)
    .split('/')
    .map(encodeURIComponent)
    .join('/')}${suffix}`;
}

function render(root, page, pages) {
  const headings = new Map();
  const markdown = new Marked({
    renderer: {
      // Raw HTML in a doc is shown as text, never passed through to the page.
      html({ text }) {
        return escapeHtml(text);
      },
      link({ href, title, tokens }) {
        const link = localLink(root, page, href, pages);
        const label = this.parser.parseInline(tokens);
        if (link === null) return label;
        return `<a href="${escapeHtml(link)}"${title ? ` title="${escapeHtml(title)}"` : ''}>${label}</a>`;
      },
      heading({ tokens, depth }) {
        const label = this.parser.parseInline(tokens);
        const base = label
          .replace(/<[^>]*>/g, '')
          .toLowerCase()
          .replace(/[^\p{L}\p{N}_\-\s]/gu, '')
          .replace(/\s/g, '-');
        const count = headings.get(base) ?? 0;
        headings.set(base, count + 1);
        return `<h${depth} id="${escapeHtml(base)}${count ? `-${count}` : ''}">${label}</h${depth}>\n`;
      },
    },
  });
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${escapeHtml(page.title)}</title></head><body><main>
${markdown.parse(page.markdown)}</main></body></html>\n`;
}

function outsideOutput(root, out) {
  let ancestor = out;
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  const physical = resolve(realpathSync(ancestor), relative(ancestor, out));
  if (inside(realpathSync(root), physical))
    throw new Error('Output must be outside the repository');
  if (existsSync(out) && (!statSync(out).isDirectory() || readdirSync(out).length)) {
    throw new Error('Output must be an empty directory');
  }
}

export function buildSite(root, destination) {
  const out = resolve(destination);
  outsideOutput(root, out);
  const pages = pagesFrom(root);
  // Validate and render everything before writing, so a broken link leaves no partial site.
  const rendered = pages.map((page) => render(root, page, pages));
  const index = indexFrom(root, pages);
  mkdirSync(out, { recursive: true });
  pages.forEach((page, i) => {
    const html = join(out, page.html);
    mkdirSync(dirname(html), { recursive: true });
    writeFileSync(html, rendered[i]);
    writeFileSync(html.replace(/\.html$/, '.md'), page.bytes);
  });
  writeFileSync(join(out, 'llms.txt'), index);
  writeFileSync(
    join(out, 'llms-full.txt'),
    pages
      .map((page) => `# ${page.html.replace(/\.html$/, '.md')}\n\n${page.markdown}\n`)
      .join('\n'),
  );
  return pages.length;
}

export function main(args, root = repository) {
  if (args.length !== 1)
    throw new Error('Usage: node packages/cli/scripts/docs-site.mjs <out> | --refresh-llms');
  if (args[0] === '--refresh-llms') writeFileSync(join(root, 'llms.txt'), generatedLlms(root));
  else buildSite(root, args[0]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`docs-site: ${error.message}`);
    process.exitCode = 1;
  }
}
