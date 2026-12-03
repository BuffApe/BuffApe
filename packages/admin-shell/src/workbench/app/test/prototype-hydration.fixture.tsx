import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { simpleData } from '../../../../../../apps/playground/prototype/studio-simple-data.ts';
import { StudioSimple } from '../../../../../../apps/playground/prototype/studio-simple-view.tsx';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../../studio/i18n/index.ts';

const translator = createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' });

export function HydratedStudio({ device = 'desktop' }: { device?: 'mobile' | 'desktop' }) {
  return (
    <I18nProvider translator={translator}>
      <StudioSimple
        data={simpleData}
        look="ready"
        pane="page"
        device={device === 'mobile' ? 'phone' : device}
      />
    </I18nProvider>
  );
}
