// The tabs of a People detail: "Details" (built in) and the tabs the product adds.
import { useT } from '@buffcore/i18n/react';
import type { ReactNode } from 'react';
import type { PeopleTab } from '../../admin-context.ts';
import { Tabs } from '../../components/Tabs.tsx';

export interface DetailTabsProps {
  /** The account's or profile's ID: what a product tab is about. */
  id: string;
  /** Names the tab row for screen readers. */
  label: string;
  /** The product's tabs. */
  tabs: readonly PeopleTab[];
  /** The open product tab's key; none means Details. */
  tab: string | undefined;
  onTab: (key: string | undefined) => void;
  /** The built-in Details view. */
  children: ReactNode;
}

const DETAILS = '';

export function DetailTabs({ id, label, tabs, tab, onTab, children }: DetailTabsProps) {
  const t = useT();
  const open = tabs.find((x) => x.key === tab);
  if (tabs.length === 0) return <>{children}</>;
  const Screen = open?.screen;
  return (
    <>
      <Tabs
        label={label}
        tabs={[
          [DETAILS, t('admin.people.details')],
          ...tabs.map((x) => [x.key, t(x.label)] as const),
        ]}
        value={open?.key ?? DETAILS}
        onChange={(key) => onTab(key === DETAILS ? undefined : key)}
      />
      {Screen ? <Screen id={id} /> : children}
    </>
  );
}
