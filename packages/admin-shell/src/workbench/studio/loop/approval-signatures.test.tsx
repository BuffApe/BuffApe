import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StudioDrawn } from '../../../../../../apps/playground/prototype/studio-drawn-view.tsx';
import { adminCatalog } from '../../../i18n/index.ts';
import { studioCatalog } from '../i18n/index.ts';
import type { RuleSignatures } from './ApprovalSignatures.tsx';

const cases: [string, RuleSignatures | undefined, boolean][] = [
  ['more than one person', { required: 2, signed: [], waiting: [] }, true],
  ['named signer', { required: 1, signed: ['Ana'], waiting: [] }, true],
  ['named waiting signer', { required: 1, signed: [], waiting: ['Sam'] }, true],
  ['unnamed single-person rule', { required: 1, signed: [], waiting: [] }, false],
  ['default single-person approval', undefined, false],
];

describe.each(['brand', 'prototype'] as const)(
  '%s approvals describe their actual signers',
  (page) => {
    it.each(cases)('%s', (_name, signatures, hidesBadge) => {
      render(
        <I18nProvider
          translator={createI18n({ catalogs: [adminCatalog, studioCatalog], locale: 'en' })}
        >
          <StudioDrawn page={page} signatures={signatures} />
        </I18nProvider>,
      );
      if (hidesBadge) {
        expect(screen.queryByText('Approval needed')).toBeNull();
        expect(screen.queryByText('You approve')).toBeNull();
        expect(screen.queryByText(/Only you can approve the brand/)).toBeNull();
        expect(screen.getByText(/of \d+ signed:/)).toBeTruthy();
      } else {
        expect(screen.getAllByText('You approve').length).toBeGreaterThan(0);
      }
      expect(screen.getByRole('button', { name: /^Approve/ })).toHaveProperty('disabled', false);
    });
  },
);
