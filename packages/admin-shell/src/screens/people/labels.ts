// Product words shown as data: an account's kind and a member's role. A product names them in
// its catalog (`admin.people.kinds.household`); with no name given, the value shows as it is.
import { useT } from '@buffcore/i18n/react';

type Word = 'kinds' | 'memberRoles';

export function useWord() {
  const t = useT();
  return (word: Word, value: string) => {
    const key = `admin.people.${word}.${value}`;
    const label = t(key);
    return label === key ? value : label;
  };
}
