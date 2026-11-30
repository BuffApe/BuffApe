import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import product from '../../../../buffcore.config.ts';
import { prototype } from './index.tsx';

it('translates the Activity scene title when the viewer switches language', () => {
  const from = location.href;
  history.replaceState(null, '', '/prototype?scene=activity');
  try {
    const Prototype = prototype({ product, apiUrl: '', appUrl: '' });
    render(<Prototype />);

    expect(screen.getByRole('button', { name: 'Activity' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'es' } });
    expect(screen.getByRole('button', { name: 'Actividad' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Actividad' })).toBeTruthy();
    expect(screen.getByTitle('Actividad').tagName).toBe('IFRAME');
    expect(screen.getByRole('button', { name: 'Home' })).toBeTruthy();
  } finally {
    history.replaceState(null, '', from);
  }
});
