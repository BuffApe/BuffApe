// @vitest-environment jsdom
import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { adminCatalog } from '../../../../packages/admin-shell/src/i18n/index.ts';
import { approvalEvidenceScenes } from '../../prototype/approvals.ts';
import { evidenceExamples } from '../../prototype/data/approvals.ts';
import { ApprovalEvidenceScene } from './prototype/ApprovalEvidenceScene.tsx';

// Rendering every evidence state in four locales took 1.91 seconds alone on Windows.
it('registers generic evidence, no-panel, typed reason and both decided states at desktop and phone', {
  timeout: 30_000,
}, () => {
  expect(approvalEvidenceScenes.map((s) => s.key)).toEqual([
    'e14-evidence',
    'e14-evidence-phone',
    'e14-no-evidence',
    'e14-no-evidence-phone',
    'e14-reason',
    'e14-reason-phone',
    'e14-rejected',
    'e14-rejected-phone',
    'e14-approved',
    'e14-approved-phone',
  ]);
  for (const [key, , props] of evidenceExamples) {
    expect(JSON.stringify(props)).not.toMatch(/function|license|licence/);
    for (const locale of ['en', 'es', 'en-XA', 'ar-XB']) {
      const translator = createI18n({ catalogs: [adminCatalog], pseudo: true, locale });
      const html = renderToStaticMarkup(
        <I18nProvider translator={translator}>
          <ApprovalEvidenceScene {...props} />
        </I18nProvider>,
      );
      const evidence = html.match(/<section aria-label=[\s\S]*?<\/section>/)?.[0];
      if (props.evidenceFacts) {
        expect(evidence?.match(/<dt /g)).toHaveLength(3);
        expect(evidence?.match(/<dd /g)).toHaveLength(3);
        expect(evidence).not.toMatch(/VALUE|Sort by/);
      } else expect(evidence).toBeUndefined();
      if (key === 'reason') expect(html).toContain(props.decisionNote);
      if (key === 'rejected' || key === 'approved') {
        expect(html).toContain(props.rows[0]?.decided?.decisionNote);
        expect(html).not.toContain('<textarea');
      }
    }
  }
});
