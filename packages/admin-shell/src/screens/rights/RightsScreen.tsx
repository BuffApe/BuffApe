// Who can do what (W9), wired: the account whose rights the signed-in person may change (`GET
// /v1/me` says which), its people and roles from identity's `list_rights`; a person's rights or a
// role's actions changed in a sheet, each change asked first. Changing rights is a person's, in
// the console: identity never offers it to machines or agents (BC-D29).
import { listRights } from '@buffcore/contracts/identity';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useState } from 'react';
import { useAdmin } from '../../admin-context.ts';
import { useConfirm } from '../../components/ConfirmDialog.tsx';
import { ErrorState, Loading, useDescribeError } from '../../components/states.tsx';
import { type RightsWords, rightsAccount, rightsData } from './map.ts';
import { type Editing, PersonEditor, RoleEditor } from './RightsSheets.tsx';
import { RightsView } from './RightsView.tsx';
import type { RightsData, RightsTab } from './types.ts';

/** A role's or an area's name from the catalogs (`admin.rights.roles.<key>`), else its key. */
function useWords(): RightsWords {
  const t = useT();
  const word = (prefix: string) => (key: string) => {
    const id = `${prefix}.${key}`;
    const said = t(id);
    return said === id ? key : said;
  };
  return { role: word('admin.rights.roles'), group: word('admin.rights.groups') };
}

export function RightsScreen() {
  const { api, me } = useAdmin();
  const accountId = rightsAccount(me)?.id ?? '';
  const [tab, setTab] = useState<RightsTab>('people');
  const [editing, setEditing] = useState<Editing | null>(null);
  const confirm = useConfirm(useDescribeError());
  const words = useWords();
  const read = useRoute(
    api,
    listRights,
    { params: { accountId } },
    { enabled: Boolean(accountId) },
  );
  const empty = { tab, actions: [], roles: [], people: [], parts: [], selfId: me.user.id };
  const data: RightsData = read.data ? rightsData(read.data, words, me.user.id, tab) : empty;
  const state = read.error ? (
    <ErrorState error={read.error} onRetry={read.refetch} />
  ) : (
    !read.data && <Loading />
  );
  const sheet = { data, accountId, onChange: setEditing, ask: confirm.ask };

  return (
    <RightsView
      {...data}
      onTab={setTab}
      onPerson={({ userId, role, rights }) =>
        setEditing({ kind: 'person', userId, draft: { role, rights }, adding: null })
      }
      onRole={(r) =>
        setEditing({ kind: 'role', key: r?.key ?? null, name: '', draft: r?.actions ?? [] })
      }
      {...(state ? { state } : {})}
      overlay={
        confirm.dialog ??
        (editing?.kind === 'person' ? (
          <PersonEditor {...sheet} editing={editing} />
        ) : (
          editing && <RoleEditor {...sheet} editing={editing} />
        ))
      }
    />
  );
}
