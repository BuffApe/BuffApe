// The sheet open on "Who can do what" (W9), wired: a person's rights or a role's actions being
// changed, and the question asked before each change is saved through identity's routes.
import { getMe, listRights, removeRole, saveRole, setRights } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { useAction } from '@buffcore/sdk/react';
import { useAdmin } from '../../admin-context.ts';
import type { ConfirmSpec } from '../../components/ConfirmDialog.tsx';
import { rightOf } from './map.ts';
import { PersonSheet } from './PersonSheet.tsx';
import { RoleSheet } from './RoleSheet.tsx';
import type { AddingRight, RightsData, RightsDraft } from './types.ts';
import { useRightWords } from './words.ts';

/** A change may change what the signed-in person holds too: read both again. */
const AFTER = [listRights.path, getMe.path];

export type Editing =
  | { kind: 'person'; userId: string; draft: RightsDraft; adding: AddingRight | null }
  | { kind: 'role'; key: string | null; name: string; draft: readonly string[] };

interface SheetProps<E> {
  data: RightsData;
  accountId: string;
  editing: E;
  onChange: (editing: Editing | null) => void;
  ask: (spec: ConfirmSpec) => void;
}

/** One person's rights: their role, the rights they hold besides, and adding one; saving asks. */
export function PersonEditor(props: SheetProps<Extract<Editing, { kind: 'person' }>>) {
  const { data, accountId, editing, onChange, ask } = props;
  const { api } = useAdmin();
  const t = useT();
  const words = useRightWords(data);
  const set = useAction(api, setRights, AFTER);
  const person = data.people.find((p) => p.userId === editing.userId);
  if (!person) return null;
  const { draft, adding } = editing;
  const change = (next: Partial<typeof editing>) => onChange({ ...editing, ...next });
  return (
    <PersonSheet
      {...data}
      person={person}
      draft={draft}
      adding={adding}
      onRole={(role) => change({ draft: { ...draft, role } })}
      onRemove={(i) =>
        change({ draft: { ...draft, rights: draft.rights.filter((_, j) => j !== i) } })
      }
      onAdding={(next) => {
        if (next === 'add' && adding) {
          return change({
            adding: null,
            draft: { ...draft, rights: [...draft.rights, rightOf(adding)] },
          });
        }
        // A new right starts on the first action, as its picker shows it.
        const first = data.actions[0]?.key ?? '';
        if (next !== 'add') change({ adding: next && { ...next, gives: next.gives || first } });
      }}
      onSave={() =>
        ask({
          title: t('admin.rights.ask.title', { name: person.name }),
          changes: words.asked(draft),
          ok: t('admin.rights.ask.ok'),
          undo: t('admin.rights.ask.undo'),
          run: async () => {
            const params = { accountId, userId: person.userId };
            await set.mutateAsync({
              params,
              body: { role: draft.role, rights: [...draft.rights] },
            });
            onChange(null);
          },
        })
      }
      onClose={() => onChange(null)}
    />
  );
}

/** What resetting a preset or removing a role of the account's own asks first. */
function useUndoAsk(role: {
  key: string;
  title: string;
  preset: boolean;
}): Omit<ConfirmSpec, 'run'> {
  const t = useT();
  return role.preset
    ? {
        title: t('admin.rights.askReset.title', { role: role.title }),
        changes: [t('admin.rights.askReset.change')],
        undo: t('admin.rights.askRole.undo'),
        ok: t('admin.rights.role.reset'),
      }
    : {
        title: t('admin.rights.askRemove.title', { role: role.title }),
        changes: [t('admin.rights.askRemove.change')],
        undo: t('admin.rights.askRemove.undo'),
        ok: t('admin.rights.role.remove'),
        danger: true,
      };
}

/** A role's actions, or a new role of the account's own; saving, resetting or removing asks. */
export function RoleEditor(props: SheetProps<Extract<Editing, { kind: 'role' }>>) {
  const { data, accountId, editing, onChange, ask } = props;
  const { api } = useAdmin();
  const t = useT();
  const save = useAction(api, saveRole, AFTER);
  const remove = useAction(api, removeRole, AFTER);
  const changing = data.roles.find((r) => r.key === editing.key) ?? null;
  const role = changing ?? { key: editing.name, title: editing.name, preset: false };
  const undo = useUndoAsk(role);
  const params = { accountId, role: role.key };
  const closing = async (done: Promise<unknown>) => {
    await done;
    onChange(null);
  };
  const gives = data.actions
    .filter((a) => editing.draft.includes(a.key))
    .map((a) => t('admin.rights.askRole.gives', { action: a.title }));
  return (
    <RoleSheet
      changing={changing}
      name={editing.name}
      draft={editing.draft}
      actions={data.actions}
      holders={data.people.filter((p) => p.role === role.key).length}
      onName={(name) => onChange({ ...editing, name: name.toLowerCase() })}
      onToggle={(key, on) =>
        onChange({
          ...editing,
          draft: on ? [...editing.draft, key] : editing.draft.filter((k) => k !== key),
        })
      }
      onUndo={() => ask({ ...undo, run: () => closing(remove.mutateAsync({ params })) })}
      onSave={() =>
        ask({
          title: t('admin.rights.askRole.title', { role: role.title }),
          changes: gives.length ? gives : [t('admin.rights.askRole.none')],
          undo: t('admin.rights.askRole.undo'),
          ok: t('admin.rights.role.save'),
          run: () => closing(save.mutateAsync({ params, body: { actions: [...editing.draft] } })),
        })
      }
      onClose={() => onChange(null)}
    />
  );
}
