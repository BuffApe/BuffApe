// One menu in the navigation editor, moved from draft P1: its links in order, each with where it
// leads on one line (cut with an ellipsis, the whole in its title), moved up or down, renamed in
// place; the rename row also removes the link (`content-p1-nav`). A view: props in, UI out.
import { Button, IconButton, Panel, TextField } from '@buffcore/admin-shell';
import { useT } from '@buffcore/i18n/react';
import { useState } from 'react';
import { bodyText, captionText, Data, monoText } from '../parts.tsx';
import { type EditLink, move, remove, rename } from './links.ts';

/** The longest link name: contract 3's. */
const MAX_LABEL = 80;

export interface MenuPanelProps {
  title: string;
  links: EditLink[];
  /** Where a link leads, as the editor shows it: a path, an address, or that it isn't live. */
  target: (link: EditLink) => string;
  onChange?: (links: EditLink[]) => void;
  onAdd?: () => void;
  /** The link being renamed, when a scene opens with one. */
  renaming?: string;
}

function Rename({
  link,
  links,
  onChange,
  onDone,
}: {
  link: EditLink;
  links: EditLink[];
  onChange: (links: EditLink[]) => void;
  onDone: () => void;
}) {
  const t = useT();
  const [label, setLabel] = useState(link.label);
  const done = (next: EditLink[]) => {
    onChange(next);
    onDone();
  };
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 'var(--space-2)',
        alignItems: 'flex-end',
        flex: 1,
      }}
    >
      <div style={{ flex: '1 1 10rem', minWidth: 0 }}>
        <TextField
          label={t('publish.admin.nav.name')}
          value={label}
          maxLength={MAX_LABEL}
          onChange={setLabel}
        />
      </div>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <Button
          variant="ghost"
          size="sm"
          icon="trash-2"
          onClick={() => done(remove(links, link.id))}
        >
          {t('publish.admin.nav.remove')}
        </Button>
        <Button variant="secondary" size="sm" onClick={onDone}>
          {t('publish.admin.nav.cancel')}
        </Button>
        <Button
          size="sm"
          disabled={!label.trim()}
          onClick={() => done(rename(links, link.id, label.trim()))}
        >
          {t('publish.admin.nav.save')}
        </Button>
      </span>
    </div>
  );
}

export function MenuPanel({ title, links, target, onChange, onAdd, renaming }: MenuPanelProps) {
  const t = useT();
  const [editing, setEditing] = useState(renaming);
  return (
    <div style={{ flex: '1 1 22rem', minWidth: 0 }}>
      <Panel
        title={title}
        action={
          onAdd && (
            <Button variant="secondary" size="sm" icon="plus" onClick={onAdd}>
              {t('publish.admin.nav.add')}
            </Button>
          )
        }
        flush
      >
        {links.length === 0 && (
          <p style={{ ...captionText, margin: 0, padding: 'var(--space-4)' }}>
            {t('publish.admin.nav.empty')}
          </p>
        )}
        <ol aria-label={title} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {links.map((link, i) => (
            <li
              key={link.id}
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 'var(--space-2)',
                alignItems: 'center',
                padding: 'var(--space-2) var(--space-4)',
                borderBlockStart: i
                  ? 'var(--border-width-hairline) solid var(--border-hairline)'
                  : 0,
              }}
            >
              {onChange && link.id === editing ? (
                <Rename
                  link={link}
                  links={links}
                  onChange={onChange}
                  onDone={() => setEditing(undefined)}
                />
              ) : (
                <>
                  <span style={{ display: 'grid', flex: '1 1 10rem', minWidth: 0 }}>
                    <Data
                      style={{
                        ...bodyText,
                        color: 'var(--text-strong)',
                        fontWeight: 'var(--weight-medium)',
                      }}
                    >
                      {link.label}
                    </Data>
                    <span
                      translate="no"
                      title={target(link)}
                      style={{
                        ...monoText,
                        color: 'var(--text-muted)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {target(link)}
                    </span>
                  </span>
                  {onChange && (
                    <span style={{ display: 'flex', gap: 'var(--space-1)' }}>
                      <IconButton
                        icon="chevron-up"
                        label={t('publish.admin.nav.up', { name: link.label })}
                        disabled={i === 0}
                        onClick={() => onChange(move(links, link.id, -1))}
                      />
                      <IconButton
                        icon="chevron-down"
                        label={t('publish.admin.nav.down', { name: link.label })}
                        disabled={i === links.length - 1}
                        onClick={() => onChange(move(links, link.id, 1))}
                      />
                      <IconButton
                        icon="pencil"
                        label={t('publish.admin.nav.rename', { name: link.label })}
                        onClick={() => setEditing(link.id)}
                      />
                    </span>
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}
