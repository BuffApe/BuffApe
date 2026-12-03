// The reading sheet: one section of the brief, or the whole brief, set for reading (headings, real
// lists, about 68 characters a line). The product's own Markdown as text: nothing in it can run.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../../components/Button.tsx';
import { Markdown } from '../../../components/Markdown.tsx';
import { Sheet } from '../../../components/Sheet.tsx';
import { monoText } from '../../../components/styles.ts';
import type { BriefPart } from './types.ts';

/** What the sheet shows: a section by the name the page gives it, or every section in order. */
export type BriefRead = { title: string; part: BriefPart } | { title: string; whole: true };

/** The whole brief as one text: each section under its own heading. */
export const wholeText = (parts: readonly BriefPart[]) =>
  parts.map((part) => `## ${part.heading}\n\n${part.text}`).join('\n\n');

export function BriefReading({
  read,
  parts,
  onAsk,
  onClose,
}: {
  read: BriefRead;
  /** Every section, for the whole brief. */
  parts: readonly BriefPart[];
  /** Puts the cursor in the chat about this section; none, no button. */
  onAsk?: (about: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const section = 'part' in read ? read.part : undefined;
  return (
    <Sheet
      title={read.title}
      size="read"
      onClose={onClose}
      sub={
        <span translate="no" style={{ ...monoText, color: 'var(--text-muted)' }}>
          {section
            ? t('studio.loop.brief.read.where', { section: section.heading })
            : 'plan/brief.md'}
        </span>
      }
      footer={
        <>
          {onAsk && (
            <Button
              variant="ghost"
              icon="message-square"
              onClick={() => {
                onAsk(
                  section
                    ? t('studio.loop.brief.read.about', { section: section.heading })
                    : read.title,
                );
                onClose();
              }}
            >
              {t('studio.loop.brief.read.ask')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('admin.common.close')}
          </Button>
        </>
      }
    >
      <Markdown size="read" source={section ? section.text : wholeText(parts)} />
    </Sheet>
  );
}
