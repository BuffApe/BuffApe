import { createI18n } from '@buffcore/i18n';
import { I18nProvider } from '@buffcore/i18n/react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { StudioDrawn } from '../../../../../../apps/playground/prototype/studio-drawn-view.tsx';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { adminCatalog } from '../../../i18n/index.ts';
import { AgentPanel } from '../frame/AgentPanel.tsx';
import { studioCatalog } from '../i18n/index.ts';
import { PrototypePage } from './PrototypePage.tsx';

function draw(ui: ReactElement, locale = 'en') {
  return render(
    <I18nProvider translator={createI18n({ catalogs: [adminCatalog, studioCatalog], locale })}>
      {ui}
    </I18nProvider>,
  );
}

const view = { version: 'v1', focus: 'patient', data: 'full', step: 4, comment: true } as const;

describe('the comment card keeps identifiers out of the ordinary review', () => {
  it('keeps the drawn card title, pin and component label, with no inactive context fields', () => {
    draw(<PrototypePage sample={studioSample} view={view} />);
    const title = screen.getByText('NoteCard').parentElement;
    expect(title?.querySelector('[aria-hidden="true"]')?.textContent).toBe('1');
    expect(title?.textContent).toContain('in Notes');
    expect(screen.getByRole('textbox', { name: 'Your comment on NoteCard' })).toBeTruthy();
    expect(screen.queryByText('Comment on this area')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Screen and journey step' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Screen key' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Journey step (from 0)' })).toBeNull();
  });

  it.each(['en', 'es'])(
    'names the live screen and journey step in %s, with Change for corrections',
    (locale) => {
      const context = vi.fn();
      const sample = {
        ...studioSample,
        proto: { ...studioSample.proto, others: [{ scene: 'notes-saved', label: 'Notes' }] },
      };
      draw(
        <PrototypePage sample={sample} view={view} onContext={context} onComment={() => {}} />,
        locale,
      );
      expect(
        screen.getByText(
          locale === 'es' ? 'Notes · Saved · paso 5 de 5' : 'Notes · Saved · step 5 of 5',
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(
          locale === 'es'
            ? 'Envía este comentario al agente de diseño. Usa Guardar este paso, toma una instantánea y registra una versión.'
            : 'Send this comment to the design agent. Use Save this step, take a snapshot, then record a version.',
        ),
      ).toBeTruthy();
      expect(screen.queryByText('NoteCard')).toBeNull();
      const group = screen.getByRole('group', {
        name: locale === 'es' ? 'Pantalla y paso del recorrido' : 'Screen and journey step',
      });
      expect(within(group).queryByRole('textbox')).toBeNull();
      expect(within(group).queryByRole('spinbutton')).toBeNull();
      expect(
        screen.getByText(locale === 'es' ? 'Zona: toda la pantalla' : 'Area: the whole screen'),
      ).toBeTruthy();
      const change = within(group).getByRole('button', {
        name: locale === 'es' ? 'Cambiar' : 'Change',
      });
      expect(change.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(change);
      expect(change.getAttribute('aria-expanded')).toBe('true');
      const field = within(group).getByRole('textbox');
      const step = within(group).getByRole('spinbutton', {
        name: /Journey step|Paso del recorrido/,
      });
      expect(within(group).getAllByRole('spinbutton')).toHaveLength(5);
      expect(field).toHaveProperty('value', 'notes-saved');
      expect(step).toHaveProperty('value', '4');
      fireEvent.change(field, { target: { value: 'notes-one' } });
      expect(context).toHaveBeenCalledWith('notes-one', 4);
      fireEvent.change(step, { target: { value: '7' } });
      expect(context).toHaveBeenCalledWith('notes-saved', 7);
      fireEvent.change(within(group).getByRole('spinbutton', { name: /Area width|Ancho del/ }), {
        target: { value: '30' },
      });
      fireEvent.click(
        within(group).getByRole('button', { name: locale === 'es' ? 'Listo' : 'Done' }),
      );
      expect(within(group).queryByRole('textbox')).toBeNull();
      expect(within(group).queryByRole('spinbutton')).toBeNull();
      expect(
        screen.getByText(
          locale === 'es' ? 'Zona: dibujada en el lienzo' : 'Area: drawn on the canvas',
        ),
      ).toBeTruthy();
    },
  );

  it.each(['prototype', 'brand'] as const)(
    'does not tell a host viewer only they can approve on %s',
    (page) => {
      draw(<StudioDrawn viewer page={page} />);
      expect(screen.getByText('Needs: approve')).toBeTruthy();
      expect(screen.queryByText('Approval needed')).toBeNull();
      expect(screen.queryByText(/Only you can approve the brand/)).toBeNull();
    },
  );

  it.each(['en', 'es'])('gives the attach button its complete accessible name in %s', (locale) => {
    draw(
      <AgentPanel
        agent={{ name: 'Codex', about: 'Prototype', messages: [] }}
        where="here"
        onAttach={() => {}}
      />,
      locale,
    );
    expect(
      screen.getByRole('button', {
        name:
          locale === 'es'
            ? 'Adjuntar una imagen o una nota de voz'
            : 'Attach an image or a voice note',
      }),
    ).toBeTruthy();
  });
});
