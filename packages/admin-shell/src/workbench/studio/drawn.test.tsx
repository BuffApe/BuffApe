import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { studioDrawnScenes } from '../../../../../apps/playground/prototype/studio-drawn.ts';
import { StudioDrawn } from '../../../../../apps/playground/prototype/studio-drawn-view.tsx';
import { studioLater } from '../../../../../apps/playground/prototype/studio-later-sample.ts';
import { studioSample } from '../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../i18n/index.ts';
import { readableText } from '../../test/helpers.tsx';
import { AgentPanel } from './frame/AgentPanel.tsx';
import { studioCatalog } from './i18n/index.ts';
import { BrandPage } from './loop/BrandPage.tsx';
import { PrototypePage } from './loop/PrototypePage.tsx';
import { ReleasePage } from './run/ReleasePage.tsx';
import { SetupPage } from './run/SetupPage.tsx';
import { Card } from './work/SwimlaneCard.tsx';

function draw(ui: ReactElement, locale = 'en') {
  return render(
    <I18nProvider
      translator={createI18n({ catalogs: [adminCatalog, studioCatalog], locale, pseudo: true })}
    >
      {ui}
    </I18nProvider>,
  );
}

const rule = { required: 2, signed: ['Ana'], waiting: ['Sam'], until: '2026-11-06T23:59:59Z' };
const view = { version: 'v1', focus: 'patient', data: 'full', step: 4 } as const;

describe('drawn host rights', () => {
  it('keeps brand and prototype approval visible, disabled and explained', () => {
    const approve = vi.fn();
    const brand = draw(
      <BrandPage
        sample={studioSample}
        level="guide"
        picked="warm"
        needsRight="approve"
        onApprove={approve}
      />,
    );
    const button = screen.getByRole('button', { name: 'Approve the brand' });
    expect(button).toHaveProperty('disabled', true);
    expect(
      document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Needs: approve');
    expect(screen.queryByText('You approve')).toBeNull();
    expect(screen.queryByText(/Only you can approve the brand/)).toBeNull();
    fireEvent.click(button);
    expect(approve).not.toHaveBeenCalled();
    brand.unmount();
    draw(
      <PrototypePage
        sample={studioSample}
        view={{ ...view, needsRight: 'approve' }}
        onApprove={approve}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Approve v1' }));
    expect(screen.getByRole('button', { name: 'Approve v1' })).toHaveProperty('disabled', true);
    expect(screen.getByText('Needs: approve')).toBeTruthy();
    expect(screen.queryByText('Approval needed')).toBeNull();
    expect(approve).not.toHaveBeenCalled();
  });

  it('disables merge, release and settings actions on their own pages', () => {
    const merge = vi.fn();
    const card = draw(
      <Card
        c={{
          id: 'C-001',
          name: 'A change',
          lane: 'M1',
          col: 'checks',
          canMerge: true,
          needsRight: 'merge',
        }}
        onMerge={merge}
      />,
    );
    const button = screen.getByRole('button', { name: 'Merge' });
    expect(button).toHaveProperty('disabled', true);
    fireEvent.click(button);
    expect(merge).not.toHaveBeenCalled();
    expect(screen.getByText('Needs: merge')).toBeTruthy();
    card.unmount();
    const release = draw(<ReleasePage release={studioLater.release} needsRight="release" />);
    expect(screen.getByText('Needs: release')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Approve.*release/i })).toHaveProperty(
      'disabled',
      true,
    );
    release.unmount();
    draw(<SetupPage setup={studioLater.setup} needsRight="settings" />);
    for (const hint of screen.getAllByText('Needs: settings')) {
      expect(hint.parentElement?.querySelector('button')).toHaveProperty('disabled', true);
    }
  });

  it('a reviewer only has prototype review and comments, with no agent or approval controls', () => {
    draw(<StudioDrawn reviewer="Sam" />);
    expect(screen.getByText('Reviewer: Sam')).toBeTruthy();
    expect(screen.queryByRole('complementary', { name: 'Your agent' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: /You’re on/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record version' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Make a draft version' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Send comment' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Select an area on this screen' })).toBeTruthy();
    const rail = screen.getByRole('navigation', { name: 'Your product' });
    expect(within(rail).getAllByRole('button')).toHaveLength(1);
    expect(within(rail).getByRole('button', { name: /Prototype/ })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Your comment on NoteCard' })).toBeTruthy();
  });
});

describe('drawn composer attachments', () => {
  it('has one attach button and shows both kinds before sending, forwarding optional callbacks', () => {
    const attach = vi.fn();
    const remove = vi.fn();
    const send = vi.fn();
    draw(
      <AgentPanel
        where="this computer"
        onAttach={attach}
        onRemoveAttachment={remove}
        onSend={send}
        agent={{
          name: 'Codex',
          about: 'Prototype',
          messages: [],
          attachments: [
            {
              id: 'image',
              kind: 'image',
              name: 'reference.png',
              src: 'data:image/png;base64,AA==',
            },
            { id: 'voice', kind: 'voice', name: 'feedback.webm' },
          ],
        }}
      />,
    );
    expect(screen.getAllByRole('button', { name: 'Attach an image or a voice note' })).toHaveLength(
      1,
    );
    const items = screen.getByRole('list', { name: 'Attached before sending' });
    expect(within(items).getAllByRole('listitem')).toHaveLength(2);
    expect(within(items).getByRole('img', { name: 'Image: reference.png' })).toBeTruthy();
    expect(within(items).getByText('Voice note: feedback.webm')).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Attach an image or a voice note' }));
    expect(attach).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Remove reference.png' }));
    expect(remove).toHaveBeenCalledWith('image');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Use this reference' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(send).toHaveBeenCalledWith('Use this reference');
  });

  it.each(['tooMany', 'notImage'] as const)(
    'renders the %s attachment error without silently dropping items',
    (attachmentError) => {
      draw(
        <StudioDrawn
          attachmentError={attachmentError}
          attachments={[{ id: 'voice', kind: 'voice', name: 'feedback.webm' }]}
        />,
      );
      expect(
        screen.getByText(
          attachmentError === 'tooMany' ? /Too many attachments/ : /That file is not an image/,
        ),
      ).toBeTruthy();
      expect(screen.getByText('Voice note: feedback.webm')).toBeTruthy();
    },
  );
});

describe('approval signatures and canvas context', () => {
  it.each(['brand', 'prototype'])(
    'shows partial %s signatures under the approval, with a localized deadline',
    (page) => {
      const ui =
        page === 'brand' ? (
          <BrandPage sample={studioSample} level="guide" picked="warm" signatures={rule} />
        ) : (
          <PrototypePage sample={studioSample} view={{ ...view, signatures: rule }} />
        );
      const en = draw(ui);
      expect(screen.getByText('1 of 2 signed: Ana; waiting for Sam, until Friday')).toBeTruthy();
      expect(screen.getByRole('button', { name: /^Approve/ })).toHaveProperty('disabled', false);
      en.unmount();
      draw(ui, 'es');
      expect(
        screen.getByText('1 de 2 firmaron: Ana; falta la firma de Sam, hasta el viernes'),
      ).toBeTruthy();
    },
  );

  it('prefills the comment card from the actual canvas scene and step, without naming a component', () => {
    const comment = vi.fn();
    draw(
      <PrototypePage
        sample={studioSample}
        view={{ ...view, comment: true }}
        onComment={comment}
        onContext={() => {}}
      />,
    );
    const context = screen.getByRole('group', { name: 'Screen and journey step' });
    expect(within(context).getByText('Saved · step 5 of 5')).toBeTruthy();
    expect(within(context).queryByRole('textbox')).toBeNull();
    expect(within(context).queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByText('NoteCard')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Send comment' }));
    expect(comment).toHaveBeenCalledWith(
      expect.objectContaining({ screen: 'notes-saved', step: 4 }),
    );
  });
});

describe.each(studioDrawnScenes)('scene $key', (scene) => {
  it.each(['en', 'es', 'en-XA'])('finds all studio strings in %s', (locale) => {
    const { container } = draw(<StudioDrawn {...scene.props} />, locale);
    expect(
      readableText(container).filter((text) => /studio\.(drawn|loop|frame|later)\./.test(text)),
    ).toEqual([]);
    if (scene.key === 'studio-viewer-merge' && locale !== 'en-XA')
      expect(
        screen.getByText(locale === 'es' ? 'Necesita: fusionar' : 'Needs: merge'),
      ).toBeTruthy();
  });
});
