import type { T } from '@buffcore/i18n';
import { useT } from '@buffcore/i18n/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTx } from './parts.tsx';
import type { WorkChange } from './types.ts';

function fittedText(node: HTMLElement, full: string, available: number) {
  const context = node.ownerDocument.createElement('canvas').getContext('2d');
  if (!context || !available) return full;
  const style = getComputedStyle(node);
  context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  if (context.measureText(full).width <= available) return full;
  const ends = Array.from(
    new Intl.Segmenter().segment(full),
    ({ index, segment }) => index + segment.length,
  );
  let start = 0;
  let end = ends.length;
  while (start < end) {
    const mid = Math.ceil((start + end) / 2);
    const prefix = full.slice(0, ends[mid - 1]).trimEnd();
    if (context.measureText(`${prefix}…`).width <= available) start = mid;
    else end = mid - 1;
  }
  return `${full.slice(0, start ? ends[start - 1] : 0).trimEnd()}…`;
}

/** Keep the complete accessible label while fitting the visible step to the phone column. */
function ShortStep({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [line, setLine] = useState(text);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    let active = true;
    const fit = () => {
      if (active) setLine(fittedText(node, text, node.getBoundingClientRect().width));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    void node.ownerDocument.fonts?.ready.then(fit);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [text]);
  return (
    <span ref={ref} style={{ display: 'block' }}>
      {line}
    </span>
  );
}

export function blockerStep(change: WorkChange, titles: ReadonlyMap<string, string>, t: T) {
  const [first, ...others] = change.blockers ?? [];
  const title = titles.get(first ?? '');
  return { title, more: others.length ? t('studio.work.waitsMore', { count: others.length }) : '' };
}

export function WorkNext({
  change,
  titles,
  short,
}: {
  change: WorkChange;
  titles: ReadonlyMap<string, string>;
  short?: string;
}) {
  const t = useT();
  const tx = useTx();
  if (change.state === 'ready' && change.markBuilt) return t('studio.work.next.onMain');
  if (short) return <ShortStep text={short} />;
  if (change.state === 'blocked' && !change.next) {
    const { title, more } = blockerStep(change, titles, t);
    return (
      <>
        {title ? tx('studio.work.waitsFor', { title }) : t('studio.work.waitsUnknown')}
        {more && <> {more}</>}
      </>
    );
  }
  if (change.state === 'later' && change.blockers?.[0]) {
    return tx('studio.work.next.after', { id: change.blockers[0] });
  }
  if (change.next === 'stopped') {
    return change.stopped?.reason
      ? t('studio.work.next.stopped', { reason: change.stopped.reason })
      : t('studio.work.next.stoppedPlain');
  }
  return change.next && t(`studio.work.next.${change.next}`);
}
