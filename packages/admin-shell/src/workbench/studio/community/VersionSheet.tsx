// The version notice's sheet (C3): What's new while the person opened it, else "Now in your
// studio" once after an upgrade. The provider holds the answer; this wires the sheet's buttons.
import type { VersionAnswer, VersionBody } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { updateNotice } from './usage-api.ts';
import { VersionNewsView } from './VersionNewsView.tsx';

export function VersionSheet({
  answer,
  open,
  close,
  act,
  seen,
  onUpgrade,
}: {
  answer?: VersionAnswer;
  open: boolean;
  close: () => void;
  act: (body: VersionBody) => void;
  /** Drops "Now in your studio" from the answer held. */
  seen: () => void;
  onUpgrade?: (text: string) => void;
}) {
  const t = useT();
  const news = answer?.news;
  const now = answer?.now;
  if (open && news) {
    const notes = news.changelogUrl;
    return (
      <VersionNewsView
        name={news.product}
        current={news.current}
        latest={news.latest}
        behind={news.behind}
        lines={news.lines}
        steps={news.stepsFor}
        security={news.security}
        now={false}
        onClose={close}
        onUpgrade={
          onUpgrade &&
          (() => {
            close();
            updateNotice('upgrade_started', news);
            onUpgrade(t('studio.version.ask', { name: news.product, version: news.latest }));
          })
        }
        onNotes={notes ? () => window.open(notes, '_blank', 'noopener,noreferrer') : undefined}
        onSkip={() => {
          close();
          updateNotice('skipped', news);
          act({ action: 'skip', version: news.latest });
        }}
      />
    );
  }
  if (!now) return null;
  return (
    <VersionNewsView
      name={now.product}
      current={now.current}
      latest={now.current}
      behind={0}
      lines={now.lines}
      steps={[]}
      security={false}
      now
      onClose={() => {
        seen();
        act({ action: 'seen' });
      }}
    />
  );
}
