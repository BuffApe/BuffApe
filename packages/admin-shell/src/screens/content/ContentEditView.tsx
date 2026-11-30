// Edit an item's draft as JSON. The server checks it against the kind's schema when it is saved
// and says what doesn't fit; nothing reaches people until a set with the draft is published.
// A view: props in, UI out.
import type { ContentItem, ContentVersionRow } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import { ActionBar } from '../../components/ActionBar.tsx';
import { Banner } from '../../components/Banner.tsx';
import { Button } from '../../components/Button.tsx';
import { Page } from '../../components/Page.tsx';
import { monoText } from '../../components/styles.ts';
import { TextArea } from '../../components/TextArea.tsx';
import { useFormat } from '../../hooks.ts';
import { type Kinds, useItemName } from './labels.tsx';
import type { SaveProblem } from './types.ts';

export interface ContentEditViewProps {
  item: Pick<ContentItem, 'kind' | 'key' | 'locale'>;
  kinds: Kinds;
  /** The version the text started from: the draft, or what is live when there is no draft. */
  from: Pick<ContentVersionRow, 'versionNo' | 'state'>;
  /** The content as JSON text, as the operator is writing it. */
  text: string;
  onText: (text: string) => void;
  /** Why the last save was refused. */
  problem?: SaveProblem | undefined;
  saving?: boolean | undefined;
  onSave: () => void;
  onCancel: () => void;
  /** What the last write said, and the dialogs it asks in. */
  notice?: ReactNode;
  overlay?: ReactNode;
}

/** A field path as the server names it (`body/content/text`), from inside the content. */
const field = (path: string) => path.replace(/^body\/content\/?/, '') || '/';

export function ContentEditView({
  item,
  kinds,
  from,
  text,
  onText,
  problem,
  saving,
  onSave,
  onCancel,
  notice,
  overlay,
}: ContentEditViewProps) {
  const t = useT();
  const f = useFormat();
  const itemName = useItemName(kinds);
  return (
    <Page
      audit={false}
      title={t('admin.content.edit.title')}
      sub={t('admin.content.edit.sub', {
        item: itemName(item),
        language: f.language(item.locale),
      })}
      actionBar={
        <ActionBar
          secondary={
            <Button variant="ghost" disabled={Boolean(saving)} onClick={onCancel}>
              {t('admin.common.cancel')}
            </Button>
          }
          status={t('admin.content.edit.status')}
          primary={
            <Button icon="check" loading={Boolean(saving)} onClick={onSave}>
              {t('admin.content.edit.save')}
            </Button>
          }
        />
      }
    >
      {notice}
      {problem && (
        <Banner tone="error" title={t('admin.content.edit.refused')}>
          {problem.message}
          {problem.issues && problem.issues.length > 0 && (
            <ul style={{ margin: 0, paddingInlineStart: 'var(--space-5)' }}>
              {problem.issues.map((issue) => (
                <li key={`${issue.path}:${issue.message}`}>
                  <span style={monoText}>{field(issue.path)}</span>: {issue.message}
                </li>
              ))}
            </ul>
          )}
        </Banner>
      )}
      <TextArea
        label={t('admin.content.edit.field')}
        help={t(`admin.content.edit.from.${from.state}`, { version: from.versionNo })}
        value={text}
        onChange={onText}
        rows={16}
        mono
        dir="ltr"
        spellCheck={false}
        {...(problem ? { error: t('admin.content.edit.fix') } : {})}
      />
      {overlay}
    </Page>
  );
}
