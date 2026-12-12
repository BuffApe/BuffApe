import { isSystemFont, type Theme } from '@buffcore/tokens';
import type { CDPSession, Frame, Page } from 'playwright-core';
import { sceneFrames } from './browser.ts';
import { type FontSample, fontSamples } from './font-samples.ts';
import { t } from './messages.ts';

const MAX_FONT_SAMPLES = 60;

async function collectSamples(
  page: Page,
  families: string[],
  fallbacks: [string, string][],
  timeLeft: () => number,
) {
  const sample = (frame: Frame, limit: number) =>
    frame.evaluate(fontSamples, { families, fallbacks, limit, deadline: Date.now() + timeLeft() });
  const { samples: main, frames: visible } = await sample(page.mainFrame(), MAX_FONT_SAMPLES);
  const frames: { frame: Frame; index: number; samples: FontSample[] }[] = [];
  let limit = MAX_FONT_SAMPLES - main.length;
  const children = timeLeft() > 0 && visible.includes(true) ? await sceneFrames(page, '') : [];
  for (const { frame, index } of children) {
    if (!limit || timeLeft() <= 0) break;
    if (!visible[index]) continue;
    const { samples } = await sample(frame, limit);
    limit -= samples.length;
    if (samples.length) frames.push({ frame, index, samples });
  }
  return { main, frames };
}

/** Chromium reports the platform fonts used by an element's text. */
export function watchFonts(page: Page, scene: string, theme: Theme | undefined) {
  if (!theme?.font) return;
  const { body, display, mono, fallbacks } = theme.font;
  const named = (name: string) => name && !isSystemFont(name);
  const stacks = [...body, ...display, ...mono].filter(named);
  if (!stacks.length) return;
  const families = [...new Set([...stacks, ...Object.values(fallbacks).filter(named)])];
  const scripts = Object.entries(fallbacks).filter(([, family]) => named(family));
  return async (timeLeft: () => number) => {
    const { main, frames } = await collectSamples(page, families, scripts, timeLeft);
    if (timeLeft() <= 0 || (!main.length && !frames.length)) return [];
    return withDocument(page.mainFrame(), timeLeft, async (doc) => {
      const details = await checkSamples(doc, main, scene, timeLeft);
      if (timeLeft() <= 0) return [];
      const ids = frames.length ? await select(doc, 'iframe') : [];
      for (const { frame, index, samples } of frames) {
        if (timeLeft() <= 0) return [];
        const nodeId = ids[index];
        if (!nodeId) continue;
        const { node } = await doc.session.send('DOM.describeNode', { nodeId });
        const root = node.contentDocument?.nodeId;
        const findings = root
          ? await checkSamples({ ...doc, root }, samples, scene, timeLeft)
          : await withDocument(frame, timeLeft, (child) =>
              checkSamples(child, samples, scene, timeLeft),
            );
        details.push(...findings);
      }
      return details;
    });
  };
}

type FontDocument = { session: CDPSession; root: number; aliases: [string, string][] };
const select = async ({ session, root }: FontDocument, selector: string) =>
  (await session.send('DOM.querySelectorAll', { nodeId: root, selector })).nodeIds;

async function withDocument(
  frame: Frame,
  timeLeft: () => number,
  read: (doc: FontDocument) => Promise<string[]>,
) {
  if (timeLeft() <= 0) return [];
  const session = await frame.page().context().newCDPSession(frame);
  const aliases: FontDocument['aliases'] = [];
  // CSS.enable reports both names for already loaded fonts.
  session.on('CSS.fontsUpdated', ({ font }) => {
    if (font?.platformFontFamily)
      aliases.push([font.fontFamily.toLowerCase(), font.platformFontFamily.toLowerCase()]);
  });
  try {
    if (timeLeft() <= 0) return [];
    await session.send('DOM.enable');
    if (timeLeft() <= 0) return [];
    await session.send('CSS.enable');
    if (timeLeft() <= 0) return [];
    const { root } = await session.send('DOM.getDocument', { depth: 0 });
    return await read({ session, root: root.nodeId, aliases });
  } finally {
    await session.detach().catch(() => {});
  }
}

async function checkSamples(
  doc: FontDocument,
  samples: FontSample[],
  scene: string,
  timeLeft: () => number,
) {
  if (!samples.length || timeLeft() <= 0) return [];
  const ids = await select(doc, samples.map(({ path }) => path).join(','));
  if (ids.length !== samples.length || timeLeft() <= 0) return [];
  const results = await Promise.all(
    samples.map(async ({ family: expected, text, ignored, loaded, accepts }, index) => {
      const nodeId = ids[index];
      if (!nodeId) return;
      const family = expected.toLowerCase();
      const names = doc.aliases.filter(([css]) => css === family).map(([, platform]) => platform);
      // Local faces can load without Chromium reporting their CSS family name.
      if (loaded && !names.length) return;
      const { fonts } = await doc.session.send('CSS.getPlatformFontsForNode', { nodeId });
      const fallback = accepts.map((name) => name.toLowerCase());
      const bundled = new Set([
        ...fallback,
        ...doc.aliases.filter(([css]) => fallback.includes(css)).map(([, platform]) => platform),
      ]);
      // A script fallback counts only as the product's own file, never a platform font.
      const matches = (font: { familyName: string; isCustomFont: boolean }) =>
        font.familyName.toLowerCase() === family ||
        (font.isCustomFont && names.includes(font.familyName.toLowerCase())) ||
        (font.isCustomFont && bundled.has(font.familyName.toLowerCase()));
      const total = fonts.reduce((sum, font) => sum + font.glyphCount, 0);
      const declared = fonts.filter(matches).reduce((sum, font) => sum + font.glyphCount, 0);
      if (!total || (declared && declared * 2 >= total - ignored)) return;
      const rendered = fonts
        .sort((a, b) => b.glyphCount - a.glyphCount)
        .find((font) => !matches(font));
      if (rendered)
        return t('prototype.fontMismatch', {
          scene,
          text,
          expected: expected.slice(0, 48),
          rendered: rendered.familyName.slice(0, 48),
        });
    }),
  );
  return results.filter((detail) => detail !== undefined);
}
