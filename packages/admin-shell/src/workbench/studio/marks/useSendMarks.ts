// The one Send: a picture of each marked screen, shot by the snapshot's browser at that device with
// the marks drawn, then one message with every mark, its note and its place. It goes through the
// composer, which sends it now or, while the agent works, queues it as one card.
import type { Attachment, MarkShotBody } from '@buffcore/contracts/workbench';
import { useLocale, useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import type { TurnControls } from '../frame/panelControls.ts';
import { type Mark, type MarkSheet, type MarksPage, marks } from './marks.ts';
import { markedScreens, marksMessage } from './marks-message.ts';

/** A chat message carries at most this many pictures (the send route's limit). */
export const PICTURES = 8;

/** One marked screen's picture request: where it is, its size, and its marks with their numbers. */
export function shotBody(
  screen: readonly Mark[],
  all: readonly Mark[],
  page: Pick<MarksPage, 'locale' | 'mode'>,
): MarkShotBody {
  const first = screen[0] as Mark;
  const { journey, step, data } = first.place;
  return {
    ...(journey ? { journey, step: step ?? 0 } : {}),
    ...(!journey && data ? { data: data as MarkShotBody['data'] } : {}),
    locale: page.locale,
    mode: page.mode,
    ...(first.scroll ? { scroll: first.scroll } : {}),
    view: first.view,
    marks: screen.map((mark) => ({
      n: all.indexOf(mark) + 1,
      kind: mark.kind,
      ...(mark.box ? { box: mark.box } : {}),
      ...(mark.points ? { points: mark.points.map(([x, y]) => [x, y] as [number, number]) } : {}),
    })),
  };
}

/** A picture of each marked screen; `missing` counts the screens that could not be shot. */
async function pictures(sheet: MarkSheet, page: MarksPage) {
  const screens = markedScreens(sheet.marks).slice(0, PICTURES);
  if (!page.shoot) return { attachments: [], missing: 0 };
  const shot = await Promise.all(
    // Only the customer app is shot: the console is not pictured (its marks are not made yet).
    screens.map((screen) =>
      screen[0]?.place.app === 'console'
        ? undefined
        : page.shoot?.(shotBody(screen, sheet.marks, page)).catch(() => undefined),
    ),
  );
  const attachments = shot.filter((picture): picture is Attachment => !!picture);
  return { attachments, missing: screens.length - attachments.length };
}

/**
 * Send every mark as one message; `shooting` while the pictures are taken. A picture that could
 * not be taken stops the send and says so (`missing`): the marks stay, Send tries again, and
 * `send(true)` sends without the pictures. Only the marks that went leave the sheet.
 */
export function useSendMarks(
  page: MarksPage,
  sheet: MarkSheet,
  composer: TurnControls['composer'],
) {
  const t = useT();
  const { locale } = useLocale();
  const [shooting, setShooting] = useState(false);
  const [missing, setMissing] = useState(0);
  const send = async (withoutPictures = false) => {
    if (shooting || !sheet.marks.length || !composer?.onMarks) return;
    setMissing(0);
    setShooting(true);
    // The marks on screen now go, once the app said how far each was scrolled (or gave up); what
    // is marked meanwhile stays.
    await marks.answered(sheet.marks);
    const ids = new Set(sheet.marks.map((mark) => mark.id));
    const latest = marks.sheet(page.key);
    const going = { ...latest, marks: latest.marks.filter((mark) => ids.has(mark.id)) };
    if (!going.marks.length) return setShooting(false);
    let attachments: Attachment[] = [];
    if (withoutPictures) setShooting(false);
    else {
      const shot = await pictures(going, page).finally(() => setShooting(false));
      if (shot.missing) return setMissing(shot.missing);
      attachments = shot.attachments;
    }
    const about = { change: page.change, version: page.version, pictures: attachments.length };
    composer.onMarks({
      text: marksMessage(going, about, t, locale),
      attachments,
      card: { ...about, marks: going.marks },
      sent: () => marks.sent(page.key, going),
    });
  };
  return { send, shooting, missing, ready: !!composer?.onMarks };
}
