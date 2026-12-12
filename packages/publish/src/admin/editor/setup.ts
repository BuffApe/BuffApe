// What the editor knows of this release, from `get_editor`: the record kinds and the blocks, as
// definitions the converter reads. The server already upgrades a body when it is read, so these
// carry versions, names and each block's settings check, from its JSON Schema (`validate.ts`);
// the server checks settings again on every save.
import { useAdmin } from '@buffcore/admin-shell';
import type { BlockDefinitions } from '@buffcore/contracts/content';
import { useT } from '@buffcore/i18n/react';
import { useRoute } from '@buffcore/sdk/react';
import { useMemo } from 'react';
import { getEditor } from './contract.ts';
import { groupOf, pickerGroups } from './picker-items.ts';
import { settingsOf } from './validate.ts';

export function useEditorSetup() {
  const { api } = useAdmin();
  const t = useT();
  const setup = useRoute(api, getEditor, {}, { staleTime: Number.POSITIVE_INFINITY });
  return useMemo(() => {
    const blocks = setup.data?.blocks ?? [];
    const defs: BlockDefinitions = new Map(
      blocks.map((b) => [
        b.type,
        {
          type: b.type,
          version: b.version,
          settings: settingsOf(b.settings),
          ...(b.labelKey ? { labelKey: b.labelKey } : {}),
        },
      ]),
    );
    const byType = new Map(blocks.map((b) => [b.type, b]));
    const label = (type: string) => {
      const key = byType.get(type)?.labelKey;
      return key ? t(key) : type;
    };
    /** A group's name: core groups by their words, a piece's by its block's `group`, else its key. */
    const groupLabel = (group: string) => {
      if (group === 'text' || group === 'media') return t(`publish.admin.picker.${group}`);
      const key = blocks.find((b) => groupOf(b.type) === group && b.groupKey)?.groupKey;
      return key ? t(key) : group;
    };
    const groups = (query: string, allowed: readonly string[] | null) =>
      pickerGroups(defs, { label: (k) => t(k), query, ...(allowed ? { allowed } : {}) }).map(
        (g) => ({ ...g, label: groupLabel(g.group) }),
      );
    const schema = (type: string) => byType.get(type)?.settings ?? null;
    return { setup, kinds: setup.data?.kinds ?? [], defs, label, groups, schema };
  }, [setup, t]);
}
export type EditorSetup = ReturnType<typeof useEditorSetup>;
