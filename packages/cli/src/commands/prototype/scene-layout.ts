// One look's layout hints (`layout-hints.ts`), worded for the report: measured in the page as
// drawn, after its picture, so the picture never changes. A scene's `layoutExceptions` set aside
// the hints it shows on purpose.
import type { LayoutException, Scene } from '@buffcore/config';
import type { Theme } from '@buffcore/tokens';
import type { Page } from 'playwright-core';
import { type LayoutFinding, layoutFindings, spacingSteps } from './layout-hints.ts';
import { type LayoutBox, measureLayout } from './layout-measure.ts';
import { layoutText } from './layout-words.ts';
import { number } from './messages.ts';
import type { SnapshotHint } from './report.ts';

/** A scene's layout hints in the report, at most: past this, its layout wants a look as a whole. */
export const MAX_LAYOUT_HINTS = 20;

/** True when the scene marks this finding as meant. */
export function setAside(finding: LayoutFinding, exceptions: readonly LayoutException[] = []) {
  const names = [finding.element, 'other' in finding ? finding.other : ''];
  return exceptions.some(
    (one) =>
      one.kind === finding.kind &&
      (!one.element || names.some((n) => n.includes(one.element ?? ''))),
  );
}

/** The finding in the reader's words. */
export function layoutDetail(scene: string, finding: LayoutFinding): string {
  switch (finding.kind) {
    case 'overlap':
      return layoutText('layout.overlap', {
        scene,
        element: finding.element,
        other: finding.other,
        width: number(finding.width),
        height: number(finding.height),
      });
    case 'edge':
      return layoutText('layout.edge', {
        scene,
        element: finding.element,
        offset: number(finding.offset),
        count: number(finding.count),
      });
    case 'padding':
      return layoutText('layout.padding', { scene, ...finding, count: number(finding.count) });
    case 'gap':
      return layoutText('layout.gap', {
        scene,
        ...finding,
        gap: number(finding.gap),
        value: number(finding.value),
      });
  }
}

/** Measure the page as it shows `look` and add its new layout hints to the scene's `hints`. */
export async function addLayoutHints(
  page: Page,
  scene: Scene,
  theme: Theme | undefined,
  look: { theme: string; mode: string; locale: string },
  hints: SnapshotHint[],
) {
  if (!theme) return;
  const boxes = JSON.parse(await page.evaluate(measureLayout)) as LayoutBox[];
  const scale = scene.surface === 'app' ? (scene.scale ?? 1) : 1;
  for (const finding of layoutFindings(boxes, spacingSteps(theme.space, scale))) {
    if (hints.length >= MAX_LAYOUT_HINTS) return;
    if (setAside(finding, scene.layoutExceptions)) continue;
    const detail = layoutDetail(scene.key, finding);
    if (!hints.some((hint) => hint.detail === detail))
      hints.push({ scene: scene.key, ...look, detail });
  }
}
