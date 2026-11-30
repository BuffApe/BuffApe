// The Content views in Spanish, in en-XA (no plain English: every word went through t()) and in
// ar-XB (mirrored: logical start and end only).
import { formatDateTime } from '@buffcore/i18n';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  drafting,
  drafts,
  item,
  kinds,
  live,
  names,
  noop,
  renderIn,
  rows,
  setRows,
  sets,
  V2,
  V3,
  variant,
} from '../../test/content.tsx';
import { plainEnglish } from '../../test/helpers.tsx';
import { AddDraftsSheet } from './AddDraftsSheet.tsx';
import { AddLanguageSheet } from './AddLanguageSheet.tsx';
import { ContentCompareView } from './ContentCompareView.tsx';
import { ContentEditView } from './ContentEditView.tsx';
import { ContentItemsView } from './ContentItemsView.tsx';
import { ContentItemView } from './ContentItemView.tsx';
import { ContentSetsView } from './ContentSetsView.tsx';
import { NewSetSheet } from './NewSetSheet.tsx';
import { ContentSetAsking } from './scenes.tsx';

const setProps = {
  kinds,
  names,
  onBack: noop,
  onOpenItem: noop,
  onAddDrafts: noop,
  onRemove: noop,
  onSubmit: noop,
  onRollBack: noop,
  onOpenReview: noop,
};
const itemProps = {
  kinds,
  sets,
  languages: rows,
  newLanguages: ['es'],
  names,
  onBack: noop,
  onEdit: noop,
  onCompare: noop,
  onVersion: noop,
  onOpenItem: noop,
  onAddLanguage: noop,
};

const everything = (
  <>
    <ContentItemsView
      items={rows}
      kinds={kinds}
      locales={['en', 'es']}
      kind=""
      locale=""
      query=""
      onKind={noop}
      onLocale={noop}
      onSearch={noop}
      onOpen={noop}
    />
    <ContentItemView {...itemProps} item={item} content={{ text: 'Welcome back' }} />
    <ContentItemView {...itemProps} item={variant} content={{ text: 'Hola' }} />
    <ContentCompareView
      item={item}
      kinds={kinds}
      start={{ versionId: V2, content: { text: 'Welcome' } }}
      end={{ versionId: V3, content: { text: 'Welcome' } }}
      onStart={noop}
      onEnd={noop}
      onBack={noop}
    />
    <ContentEditView
      item={item}
      kinds={kinds}
      from={{ versionNo: 3, state: 'draft' }}
      text="{}"
      onText={noop}
      onSave={noop}
      onCancel={noop}
      problem={{ message: 'Nope', issues: [{ path: 'body/content/text', message: 'Short' }] }}
    />
    <ContentSetsView
      sets={setRows}
      kinds={kinds}
      show="all"
      onShow={noop}
      kind=""
      onKind={noop}
      onOpen={noop}
      onNew={noop}
    />
    <ContentSetAsking {...setProps} set={drafting} ask="submit" />
    <ContentSetAsking {...setProps} set={live} ask="rollBack" />
    <AddLanguageSheet item={item} languages={['es']} onCancel={noop} onSubmit={noop} />
    <NewSetSheet kinds={kinds} locales={['en', 'es']} onCancel={noop} onSubmit={noop} />
    <AddDraftsSheet
      title="Tips · October"
      drafts={drafts}
      kinds={kinds}
      onCancel={noop}
      onSubmit={noop}
    />
  </>
);

describe('Content views in other languages', () => {
  it('speaks Spanish', () => {
    renderIn(everything, 'es');
    expect(screen.getByRole('table', { name: 'Elementos de contenido' })).toBeTruthy();
    expect(screen.getAllByText('Desactualizado').length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Editar borrador' }).length).toBe(2);
    expect(screen.getByRole('table', { name: 'Conjuntos de contenido' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Enviar “Tips · October” a revisión' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Nuevo conjunto' })).toBeTruthy();
    expect(screen.getAllByText('Consejo · welcome').length).toBeGreaterThan(0);
  });

  it('en-XA leaves no plain English: every label, heading and button went through t()', () => {
    const data = [
      'welcome',
      'daily',
      'pin',
      'search',
      'text',
      'Welcome back',
      'Welcome',
      'Hola',
      'Nope',
      'Short',
      'Tips · October',
      'Tips · September',
      'Tips · Spanish',
      'CS-0100',
      'CS-0050',
      'Olivia Owner',
      // Dates and language names come from Intl, which has no pseudo-language of its own.
      'Spanish',
      'English',
      ...[...item.versions, ...variant.versions].flatMap((v) => [
        formatDateTime('en-XA', v.createdAt),
        ...(v.publishedAt ? [formatDateTime('en-XA', v.publishedAt)] : []),
      ]),
      ...setRows.map((s) => formatDateTime('en-XA', s.createdAt)),
      formatDateTime('en-XA', drafting.createdAt),
      formatDateTime('en-XA', live.publishedAt as string),
    ];
    const { container } = renderIn(everything, 'en-XA');
    expect(plainEnglish(container, data)).toEqual([]);
  });

  it('ar-XB mirrors: the views use logical start and end only', () => {
    const { container } = renderIn(everything, 'ar-XB');
    expect(container.innerHTML).not.toMatch(
      /(margin|padding|border)-(left|right)|text-align: (left|right)|[^-]left:|[^-]right:/,
    );
  });
});
