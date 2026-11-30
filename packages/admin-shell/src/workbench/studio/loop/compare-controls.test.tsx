import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../../apps/playground/prototype/studio-sample.ts';
import { LoopLocale } from '../../app/test/loop-fixture.tsx';
import { Compare } from './ProtoCompare.tsx';

describe('comparison selection is the container decision', () => {
  it('keeps two-version selects enabled with a handler, and disables them without one', () => {
    const onPair = vi.fn();
    const proto = { ...studioSample.proto, versions: studioSample.proto.versions.slice(0, 2) };
    const draw = (handler?: typeof onPair) => (
      <LoopLocale>
        <Compare proto={proto} live pair={['v1', 'v2']} onPair={handler} />
      </LoopLocale>
    );
    const f = render(draw(onPair));
    for (const select of screen.getAllByRole('combobox'))
      expect(select).toHaveProperty('disabled', false);
    fireEvent.change(screen.getByRole('combobox', { name: 'Compare from' }), {
      target: { value: 'v1' },
    });
    expect(onPair).toHaveBeenCalledExactlyOnceWith('v1', 'v2');
    f.rerender(draw());
    for (const select of screen.getAllByRole('combobox'))
      expect(select).toHaveProperty('disabled', true);
  });
});
