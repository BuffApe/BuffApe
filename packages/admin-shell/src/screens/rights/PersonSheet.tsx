// One person's rights in the account: their role on the whole account, and the single rights they
// hold besides it, each on the whole account or on one part of it. Saving asks first.
import { useT } from '@buffcore/i18n/react';
import { Button } from '../../components/Button.tsx';
import { Choice } from '../../components/Choice.tsx';
import { Select } from '../../components/Select.tsx';
import { Sheet } from '../../components/Sheet.tsx';
import { bodyText, captionText } from '../../components/styles.ts';
import type { AddingRight, RightsData, RightsDraft, RightsPerson } from './types.ts';
import { useRightWords } from './words.ts';

export interface PersonSheetProps extends Pick<RightsData, 'actions' | 'roles' | 'parts'> {
  person: RightsPerson;
  draft: RightsDraft;
  /** A right being added, before it joins the list; null when none is. */
  adding: AddingRight | null;
  onRole: (role: string) => void;
  onRemove: (index: number) => void;
  /** Start adding a right, change the one being added, or add it (`'add'`). */
  onAdding: (adding: AddingRight | 'add' | null) => void;
  onSave: () => void;
  onClose: () => void;
}

const caption = { ...captionText, fontWeight: 'var(--weight-regular)' } as const;
const heading = {
  ...bodyText,
  color: 'var(--text-strong)',
  fontWeight: 'var(--weight-semibold)',
} as const;
const row = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'var(--space-2)',
} as const;

function AddRight({
  adding,
  onAdding,
  ...data
}: Pick<PersonSheetProps, 'actions' | 'roles' | 'parts' | 'onAdding'> & { adding: AddingRight }) {
  const t = useT();
  const words = useRightWords(data);
  const gives = [
    ...data.actions.map((a) => ({ value: a.key, label: `${a.group} · ${a.title}` })),
    ...data.roles.map((r) => ({ value: r.key, label: words.gives(r.key) })),
  ];
  const where = [
    { value: '', label: t('admin.rights.wholeAccount') },
    ...data.parts.map((p) => ({ value: `${p.type}:${p.id}`, label: p.title })),
  ];
  return (
    <>
      <Select
        label={t('admin.rights.add.gives')}
        value={adding.gives}
        options={gives}
        onChange={(value) => onAdding({ ...adding, gives: value })}
      />
      <Select
        label={t('admin.rights.add.where')}
        value={adding.where}
        options={where}
        onChange={(value) => onAdding({ ...adding, where: value })}
      />
      <div style={row}>
        <Button variant="ghost" onClick={() => onAdding(null)}>
          {t('admin.common.cancel')}
        </Button>
        <Button variant="secondary" icon="plus" onClick={() => onAdding('add')}>
          {t('admin.rights.add.confirm')}
        </Button>
      </div>
    </>
  );
}

export function PersonSheet(props: PersonSheetProps) {
  const { person, draft, adding, onRole, onRemove, onAdding, onSave, onClose } = props;
  const t = useT();
  const words = useRightWords(props);
  const changed =
    JSON.stringify(draft) !== JSON.stringify({ role: person.role, rights: person.rights });
  return (
    <Sheet
      title={t('admin.rights.person.title', { name: person.name })}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('admin.common.cancel')}
          </Button>
          <Button onClick={onSave} disabled={!changed}>
            {t('admin.rights.person.save')}
          </Button>
        </>
      }
    >
      <Choice
        label={t('admin.rights.person.role')}
        value={draft.role}
        options={props.roles.map((r) => ({ value: r.key, label: r.title, help: words.holds(r) }))}
        onChange={onRole}
      />
      <span style={heading}>{t('admin.rights.person.also')}</span>
      <span style={caption}>{t('admin.rights.person.alsoHelp')}</span>
      {draft.rights.length === 0 && <span style={caption}>{t('admin.rights.onlyRole')}</span>}
      {draft.rights.map((r, i) => (
        <div key={`${r.gives} ${r.part?.id ?? ''}`} style={row}>
          <span>{words.right(r)}</span>
          <Button
            size="sm"
            variant="ghost"
            icon="x"
            aria-label={t('admin.rights.removeNamed', { right: words.right(r) })}
            onClick={() => onRemove(i)}
          >
            {t('admin.rights.remove')}
          </Button>
        </div>
      ))}
      {adding ? (
        <AddRight {...props} adding={adding} />
      ) : (
        <div>
          <Button
            variant="secondary"
            icon="plus"
            onClick={() => onAdding({ gives: '', where: '' })}
          >
            {t('admin.rights.add.start')}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
