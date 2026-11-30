import type { AutoChoice, Viewer } from '@buffcore/contracts/workbench';
import { useT } from '@buffcore/i18n/react';
import { Page } from '../../../../../packages/admin-shell/src/components/Page.tsx';
import { AutoChoices } from '../../../../../packages/admin-shell/src/workbench/studio/loop/AutoChoices.tsx';
import {
  type BrandApproval,
  BrandApprovalCard,
} from '../../../../../packages/admin-shell/src/workbench/studio/loop/BrandApproval.tsx';

export function AutoChoiceScene({
  page,
  choices,
  approval,
  viewer,
}: {
  page: 'brief' | 'brand' | 'work';
  choices: AutoChoice[];
  approval?: BrandApproval;
  viewer?: Viewer;
}) {
  const t = useT();
  return (
    <Page title={t(`studio.frame.page.${page}`)}>
      <AutoChoices viewer={viewer} choices={choices} page={page} onChange={() => {}} />
      {approval && <BrandApprovalCard approval={approval} onChange={() => {}} />}
    </Page>
  );
}
