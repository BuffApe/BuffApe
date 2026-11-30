import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioSample } from '../../../../../apps/playground/prototype/studio-sample.ts';
import { AppUrl } from '../studio/frame/RealApp.tsx';
import { PrototypePage } from '../studio/loop/PrototypePage.tsx';
import { protoView } from './prototype.ts';
import { LoopLocale, loopFacts } from './test/loop-fixture.tsx';
import { usePrototypeUi } from './usePrototypeUi.ts';

function Player() {
  const journeys = studioSample.journeys.flatMap((role) => role.journeys);
  const { ui, update, player } = usePrototypeUi(journeys);
  return (
    <LoopLocale>
      <AppUrl url="https://app.example.test">
        <PrototypePage
          sample={studioSample}
          view={{
            ...protoView(loopFacts(), 'C-001', ui),
            live: false,
            approved: false,
            approvedVersion: undefined,
          }}
          onJourney={(journey) => update({ journey, step: 0 })}
          onPlayer={player}
          onDevice={(device) => update({ device })}
          onFocus={(focus) => update({ focus })}
        />
      </AppUrl>
    </LoopLocale>
  );
}

afterEach(() => vi.useRealTimers());
describe('the prototype container choices', () => {
  it('selects a journey, steps to its last step and starts over', () => {
    render(<Player />);
    const select = screen.getByRole('combobox', { name: 'Journey' }) as HTMLSelectElement;
    const next = select.options[1];
    if (!next) throw new Error('Missing alternate journey');
    fireEvent.change(select, { target: { value: next.value } });
    expect(select.value).toBe(next.value);
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByText(/Step 2 of/)).toBeTruthy();
    for (let i = 0; i < 30; i++) fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    const journey = studioSample.journeys
      .flatMap((role) => role.journeys)
      .find((j) => j.id === next.value);
    if (!journey) throw new Error('Missing chosen journey');
    expect(
      screen.getByText(new RegExp(`Step ${journey.steps.length} of ${journey.steps.length}`)),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.getByText(/Step 1 of/)).toBeTruthy();
  });

  it('plays once a second, stops on another press, and stops at the last step', () => {
    vi.useFakeTimers();
    const f = render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByText(/Step 2 of/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tablet' }));
    expect(screen.getByRole('button', { name: 'Tablet' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(document.querySelector('iframe[data-frame="tablet"]')?.getAttribute('data-frame')).toBe(
      'tablet',
    );
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByText(/Step 2 of/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    for (let i = 0; i < 20; i++) act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole('button', { name: 'Play' }).getAttribute('aria-pressed')).toBe('false');
    f.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
