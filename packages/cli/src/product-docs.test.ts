import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const scripts = join(repo, 'packages/cli/scripts/product-docs.mjs');
const { copyProductDocs, plainLinks, productDocs } = (await import(
  pathToFileURL(scripts).href
)) as {
  copyProductDocs: (source: string, target: string) => void;
  plainLinks: (text: string) => string;
  productDocs: string[];
};

const out = mkdtempSync(join(tmpdir(), 'ape-product-docs-'));
const target = join(out, 'docs');
beforeAll(() => copyProductDocs(join(repo, 'docs'), target));
afterAll(() => rmSync(out, { recursive: true, force: true }));
const targets = (text: string) => [...text.matchAll(/\]\(([^)\s]+)/g)].map((m) => m[1] as string);
const headingsByAnchor = (text: string) =>
  new Map(
    [...text.matchAll(/^#{1,6} (.+)$/gm)].map(([, heading = '']) => [
      heading
        .toLowerCase()
        .replace(/[^\w -]/g, '')
        .replaceAll(' ', '-'),
      heading,
    ]),
  );

describe("the documents a product's agent reads", () => {
  it('turns a link to a document the package does not ship into its words', () => {
    expect(
      plainLinks(
        'See [the decision](DECISIONS.md#bc-adr-040), [the process](PROCESS.md#a-change), [web](https://example.test/a), [here](#top) and [plan](plans/x.md).',
      ),
    ).toBe(
      'See the decision, [the process](PROCESS.md#a-change), [web](https://example.test/a), [here](#top) and plan.',
    );
    // Another folder's file of the same name is not the shipped one.
    expect(plainLinks('[x](direction/PROTOTYPE.md) [y](../PROCESS.md)')).toBe('x y');
  });

  it('copies the four guides from docs/ with no link leading outside them', () => {
    expect(readdirSync(target).sort()).toEqual([
      'EXTENSIONS.md',
      'PROCESS.md',
      'PROTOTYPE.md',
      'WORKBENCH.md',
    ]);
    for (const name of productDocs) {
      const text = readFileSync(join(target, name), 'utf8');
      for (const link of targets(text))
        expect(
          /^(?:https?:|mailto:|#)/.test(link) || productDocs.includes(link.replace(/#.*$/, '')),
          `${name} links to ${link}`,
        ).toBe(true);
    }
  });

  it('preserves the three headings the extension skill cites', () => {
    const headings = headingsByAnchor(readFileSync(join(target, 'EXTENSIONS.md'), 'utf8'));
    expect(headings.get('writing-and-installing-one-as-built-f26')).toBe(
      'Writing and installing one (as built, F2.6)',
    );
    expect(headings.get('extensions-using-each-other-ao2')).toBe(
      'Extensions using each other (AO2)',
    );
    expect(headings.get('the-catalog')).toBe('The catalog');
  });

  it('resolves every shipped guide\x27s file and heading links', () => {
    for (const guide of productDocs) {
      const text = readFileSync(join(target, guide), 'utf8');
      const own = headingsByAnchor(text);
      for (const link of targets(text)) {
        if (/^(?:https?:|mailto:)/.test(link)) continue;
        const [file, anchor] = link.split('#');
        if (file) expect(productDocs, `${guide} links to ${link}`).toContain(file);
        if (anchor) {
          const linked = file ? headingsByAnchor(readFileSync(join(target, file), 'utf8')) : own;
          expect(linked.has(anchor), `${guide} links to ${link}`).toBe(true);
        }
      }
    }
  });

  it("names plan/not-this.md in a new product's AGENTS.md: quote the line and ask on a conflict", () => {
    const text = readFileSync(join(repo, 'packages/cli/templates/product/AGENTS.md'), 'utf8');
    expect(text).toMatch(/`plan\/not-this\.md`[^\n]*quote it and ask/);
  });

  it('are in the package: files lists docs, and the build copies them there', () => {
    const cli = join(repo, 'packages/cli');
    expect(JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8')).files).toContain('docs');
    expect(readFileSync(join(cli, 'scripts/bundle.mjs'), 'utf8')).toContain('copyProductDocs');
  });

  it("are named in a new product's AGENTS.md, with what Autopilot does", () => {
    const text = readFileSync(join(repo, 'packages/cli/templates/product/AGENTS.md'), 'utf8');
    expect(text).toContain('node_modules/@buffcore/cli/docs/');
    for (const level of ['You drive', 'Review', 'Lead', 'Autopilot']) expect(text).toContain(level);
    expect(text).toMatch(/never starts the next build/);
    // The template no longer points at a BuffCore-only copy of the stages.
    expect(text).not.toContain("BuffCore's `PROCESS.md`");
  });
});
