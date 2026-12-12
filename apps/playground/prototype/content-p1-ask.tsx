// Draft P1: a writer asks an editor to publish, with an optional note. A view only.
import { Button } from '../../../packages/admin-shell/src/components/Button.tsx';
import { Sheet } from '../../../packages/admin-shell/src/components/Sheet.tsx';
import { bodyText } from '../../../packages/admin-shell/src/components/styles.ts';
import { TextArea } from '../../../packages/admin-shell/src/components/TextArea.tsx';
import { useP1T } from './content-p1-words.ts';

const tap = () => {};

/** A writer's request: an optional note to the editors, then Send. */
export function AskEditorSheet() {
  const t = useP1T();
  return (
    <Sheet
      title={t('p1.ask.title')}
      sub={<span style={bodyText}>{t('p1.ask.sub')}</span>}
      onClose={tap}
      manageFocus={false}
      footer={
        <>
          <Button variant="secondary" onClick={tap}>
            {t('p1.schedule.cancel')}
          </Button>
          <Button icon="send" onClick={tap}>
            {t('p1.ask.send')}
          </Button>
        </>
      }
    >
      <TextArea label={t('p1.ask.note')} help={t('p1.ask.noteHelp')} />
    </Sheet>
  );
}
