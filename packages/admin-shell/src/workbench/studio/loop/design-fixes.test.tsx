import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { studioActions } from '../../app/actions.ts';
import { LoopLocale, loopFacts } from '../../app/test/loop-fixture.tsx';
import { CommentCard } from './ProtoComment.tsx';
import { PrototypePage } from './PrototypePage.tsx';
import { ServedBrand } from './ServedBrand.tsx';

function ProtoCommentFixture({ invalid }: { invalid?: 'screen' | 'area' }) {
  const proto = {
    ...studioSample.proto,
    comment: { ...studioSample.proto.comment, screen: invalid === 'screen' ? '' : 'notes-saved' },
  };
  return (
    <CommentCard
      proto={proto}
      text="Please increase the spacing."
      onComment={vi.fn()}
      onContext={vi.fn()}
      area={{ x: 0, y: 0, w: invalid === 'area' ? 0 : 100, h: 100 }}
    />
  );
}

it.each(['en', 'es'])('holds Auto brand choices after a stored approval (%s)', (locale) => {
  const state = loopFacts();
  if (!state.agents.file) throw new Error('missing agent settings');
  state.agents.file.level = 'auto';
  state.effectiveLevel = 'auto';
  const onStep = vi.fn();
  render(
    <LoopLocale locale={locale}>
      <ServedBrand state={state} actions={studioActions(vi.fn())} onStep={onStep} />
    </LoopLocale>,
  );
  const choices = screen.getAllByRole('button', { name: /^(Change to|Cambiar a)/ });
  expect(choices.length).toBeGreaterThan(0);
  for (const choice of choices) {
    expect(choice).toHaveProperty('disabled', true);
    const group = choice.closest('fieldset');
    const reason = document.getElementById(group?.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toBe(locale === 'es' ? 'Aprobada' : 'Approved');
    expect(group?.lastElementChild).toBe(reason);
    fireEvent.click(choice);
  }
  expect(onStep).not.toHaveBeenCalled();
});

it.each(['en', 'es'])(
  'keeps the comment reason directly under Send only while invalid (%s)',
  (locale) => {
    const sample = {
      ...studioSample,
      proto: { ...studioSample.proto, comment: { ...studioSample.proto.comment, text: '' } },
    };
    const onComment = vi.fn();
    const label = locale === 'es' ? 'Enviar comentario' : 'Send comment';
    const why =
      locale === 'es'
        ? 'Escribe un comentario y elige su pantalla antes de enviarlo'
        : 'Write a comment and choose its screen before sending';
    render(
      <LoopLocale locale={locale}>
        <PrototypePage
          sample={sample}
          view={{
            version: 'v1',
            focus: 'patient',
            data: 'full',
            step: 0,
            comment: true,
            live: true,
          }}
          onContext={vi.fn()}
          onComment={onComment}
        />
      </LoopLocale>,
    );
    const send = screen.getByRole('button', { name: label });
    expect(send).toHaveProperty('disabled', true);
    const reason = document.getElementById(send.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toBe(why);
    expect(send.nextElementSibling).toBe(reason);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: label })).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'More space around the title.' },
    });
    const ready = screen.getByRole('button', { name: label });
    expect(ready).toHaveProperty('disabled', false);
    expect(ready.getAttribute('aria-describedby')).toBeNull();
    expect(screen.queryByText(why)).toBeNull();
    fireEvent.click(ready);
    expect(onComment).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'More space around the title.' }),
    );
  },
);

it.each(['screen', 'area'] as const)(
  'uses Send validation for a missing or invalid %s',
  (invalid) => {
    const f = render(
      <LoopLocale>
        <ProtoCommentFixture invalid={invalid} />
      </LoopLocale>,
    );
    const send = screen.getByRole('button', { name: 'Send comment' });
    expect(send).toHaveProperty('disabled', true);
    const reason = document.getElementById(send.getAttribute('aria-describedby') ?? '');
    expect(send.nextElementSibling).toBe(reason);
    expect(reason?.textContent).toBe('Write a comment and choose its screen before sending');
    f.rerender(
      <LoopLocale>
        <ProtoCommentFixture />
      </LoopLocale>,
    );
    expect(screen.getByRole('button', { name: 'Send comment' })).toHaveProperty('disabled', false);
    expect(screen.queryByText('Write a comment and choose its screen before sending')).toBeNull();
  },
);

it('explains a disabled Close without a compare callback, including a non-live comparison', () => {
  const onCompare = vi.fn();
  const draw = (action?: typeof onCompare) => (
    <LoopLocale>
      <PrototypePage sample={studioSample} moment="proto-v2" onCompare={action} />
    </LoopLocale>
  );
  const f = render(draw());
  const close = screen.getByRole('button', { name: 'Close compare and play v2' });
  expect(close).toHaveProperty('disabled', true);
  const group = close.closest('fieldset');
  const reason = document.getElementById(group?.getAttribute('aria-describedby') ?? '');
  expect(reason?.textContent).toBe('Not available here');
  expect(group?.lastElementChild).toBe(reason);
  f.rerender(draw(onCompare));
  const ready = screen.getByRole('button', { name: 'Close compare and play v2' });
  expect(ready).toHaveProperty('disabled', false);
  expect(ready.closest('fieldset')?.getAttribute('aria-describedby')).toBeNull();
  fireEvent.click(ready);
  expect(onCompare).toHaveBeenCalledWith('v2', 'v2');
});
