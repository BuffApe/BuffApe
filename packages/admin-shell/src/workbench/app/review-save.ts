// Settings › Agents: the fresh look's switch saves like the level's Never ask. Its press shows while
// it saves, a second press waits for the answer, and a refusal is said beside it, never "Saved".
import { useT } from '@buffcore/i18n/react';
import { useRef, useState } from 'react';
import type { FreshActions } from './fresh.ts';

export function useReviewSave(on: boolean, setting?: FreshActions['setting']) {
  const t = useT();
  const [press, setPress] = useState<boolean>();
  const [refusal, setRefusal] = useState<string>();
  const saving = useRef(false);
  const onChange =
    setting &&
    (async (next: boolean) => {
      if (saving.current) return;
      saving.current = true;
      setPress(next);
      setRefusal(undefined);
      const said = await setting(next).catch(() => '');
      saving.current = false;
      setPress(undefined);
      if (said !== true) setRefusal(said || t('studio.fresh.setting.refused'));
    });
  return { on: press ?? on, busy: press !== undefined, refusal, onChange };
}
