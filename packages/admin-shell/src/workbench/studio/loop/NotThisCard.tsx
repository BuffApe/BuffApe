// The Brief's "Not this project": the lines the owner never wants, in their words, each with Edit,
// and Add a line. An edit or a new line goes through the Brief chat (the agent edits
// plan/not-this.md; Save keeps it), so there is no write here.
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { Badge } from '../../../components/Badge.tsx';
import { Button } from '../../../components/Button.tsx';
import { captionText } from '../../../components/styles.ts';
import { TextField } from '../../../components/TextField.tsx';
import { BriefSection, briefMuted, briefText, hairline, plainList } from './BriefSection.tsx';
import { row } from './parts.tsx';

export interface NotThisCardProps {
  lines: readonly string[];
  /** The product's name, for the lead. */
  name: string;
  /** A line being typed at the start (a scene or a test). */
  typing?: string;
  onAdd?: (line: string) => void;
  /** Asks the agent to change a line to new words. */
  onEdit?: (line: string, to: string) => void;
  first?: boolean;
}

/** A line's words, a field and a send: Add a line and Edit share it. */
function LineField(props: {
  label: string;
  start: string;
  /** Edit: sending the line unchanged asks for nothing. */
  edit?: boolean;
  action: string;
  onSend?: (line: string) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(props.start);
  const line = draft.trim();
  return (
    <div style={{ ...row, alignItems: 'flex-end' }}>
      <TextField
        label={props.label}
        value={draft}
        onChange={setDraft}
        autoFocus
        style={{ flex: '1 1 12rem' }}
      />
      <Button
        variant="secondary"
        disabled={!props.onSend || !line || (props.edit && line === props.start.trim())}
        onClick={() => props.onSend?.(line)}
      >
        {props.action}
      </Button>
      <Button variant="ghost" onClick={props.onCancel}>
        {t('admin.common.cancel')}
      </Button>
    </div>
  );
}

export function NotThisCard({ lines, name, typing, onAdd, onEdit, first }: NotThisCardProps) {
  const t = useT();
  const [adding, setAdding] = useState(typing !== undefined);
  const [editing, setEditing] = useState<number>();
  return (
    <BriefSection
      first={first}
      title={t('studio.start.not.title')}
      badge={lines.length ? <Badge>{String(lines.length)}</Badge> : undefined}
    >
      <p style={briefMuted}>{t('studio.start.not.lead', { name })}</p>
      {lines.length ? (
        <ul style={{ ...plainList, gap: 0 }}>
          {lines.map((line, i) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the owner's own lines, in file order; two may match
              key={i}
              style={{
                paddingBlock: 'var(--space-1)',
                ...(i ? { borderBlockStart: hairline } : {}),
              }}
            >
              {editing === i ? (
                <LineField
                  label={t('studio.start.not.editField')}
                  start={line}
                  edit
                  action={t('studio.start.not.editSend')}
                  onSend={
                    onEdit &&
                    ((to) => {
                      onEdit(line, to);
                      setEditing(undefined);
                    })
                  }
                  onCancel={() => setEditing(undefined)}
                />
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                  <span
                    translate="no"
                    style={{ ...briefText, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}
                  >
                    {line}
                  </span>
                  <Button
                    variant="ghost"
                    icon="pencil"
                    aria-label={t('studio.start.not.editAbout', { line })}
                    disabled={!onEdit}
                    onClick={() => setEditing(i)}
                  >
                    {t('studio.start.not.edit')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p style={briefText}>{t('studio.start.not.empty')}</p>
      )}
      {adding ? (
        <LineField
          label={t('studio.start.not.field')}
          start={typing ?? ''}
          action={t('studio.start.not.add')}
          onSend={
            onAdd &&
            ((line) => {
              onAdd(line);
              setAdding(false);
            })
          }
          onCancel={() => setAdding(false)}
        />
      ) : (
        <div>
          <Button variant="secondary" icon="plus" onClick={() => setAdding(true)}>
            {t('studio.start.not.field')}
          </Button>
        </div>
      )}
      <span style={captionText}>{t('studio.start.not.note')}</span>
    </BriefSection>
  );
}
