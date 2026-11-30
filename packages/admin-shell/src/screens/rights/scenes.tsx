// Who can do what (W9) for prototype scenes: the people and the roles, a person's rights or a
// role's actions being changed, and the question asked before a person's rights change. Approved
// (BC-D29) and wired in `RightsScreen`; exported through `@buffcore/admin-shell/prototype`.
import { useT } from '@buffcore/i18n/react';
import { ConfirmDialog } from '../../components/ConfirmDialog.tsx';
import { PersonSheet } from './PersonSheet.tsx';
import { RightsView } from './RightsView.tsx';
import { RoleSheet } from './RoleSheet.tsx';
import type { AddingRight, RightsData, RightsDraft, RightsPerson } from './types.ts';
import { useRightWords } from './words.ts';

export type * from './types.ts';
export { RightsView };

/** In a scene, the buttons do nothing. */
const noop = () => {};

export interface RightsSceneProps extends RightsData {
  /** A person's rights being changed: whose, as changed so far, and a right being added. */
  person?: { userId: string; draft: RightsDraft; adding?: AddingRight };
  /** A role's actions being changed (null: a new role, with its name). */
  role?: { key: string | null; name?: string; draft: readonly string[] };
  /** Ask before the person's changed rights are saved. */
  asking?: boolean;
}

/** What saving a person's rights says first: their role, and each right they will hold besides. */
function Asking({
  person,
  draft,
  data,
}: {
  person: RightsPerson;
  draft: RightsDraft;
  data: RightsData;
}) {
  const t = useT();
  const words = useRightWords(data);
  return (
    <ConfirmDialog
      title={t('admin.rights.ask.title', { name: person.name })}
      changes={words.asked(draft)}
      ok={t('admin.rights.ask.ok')}
      undo={t('admin.rights.ask.undo')}
      onOk={noop}
      onCancel={noop}
    />
  );
}

function Overlay({ person, role, asking, ...data }: RightsSceneProps) {
  const who = person && data.people.find((p) => p.userId === person.userId);
  if (who && person && asking) return <Asking person={who} draft={person.draft} data={data} />;
  if (who && person) {
    return (
      <PersonSheet
        {...data}
        person={who}
        draft={person.draft}
        adding={person.adding ?? null}
        onRole={noop}
        onRemove={noop}
        onAdding={noop}
        onSave={noop}
        onClose={noop}
      />
    );
  }
  if (!role) return null;
  const changing = data.roles.find((r) => r.key === role.key) ?? null;
  return (
    <RoleSheet
      changing={changing}
      {...(role.name === undefined ? {} : { name: role.name })}
      draft={role.draft}
      actions={data.actions}
      holders={data.people.filter((p) => p.role === role.key).length}
      onName={noop}
      onToggle={noop}
      onUndo={noop}
      onSave={noop}
      onClose={noop}
    />
  );
}

/** Who can do what, with a sheet or a question as the props say. */
export function RightsScene(props: RightsSceneProps) {
  const { person: _person, role: _role, asking: _asking, ...data } = props;
  return (
    <RightsView
      {...data}
      onTab={noop}
      onPerson={noop}
      onRole={noop}
      overlay={<Overlay {...props} />}
    />
  );
}
