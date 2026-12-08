import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import product from '../../../../buffcore.config.ts';
import { prototype } from './index.tsx';

it('shows the Activity scene, with no language switch while the product offers one language', () => {
  const from = location.href;
  history.replaceState(null, '', '/prototype?scene=activity');
  try {
    const Prototype = prototype({ product, apiUrl: '', appUrl: '' });
    render(<Prototype />);

    expect(screen.getByRole('button', { name: 'Activity' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Activity' })).toBeTruthy();
    expect(screen.queryByLabelText('Language')).toBeNull();
    expect(screen.getByTitle('Activity').tagName).toBe('IFRAME');
    expect(screen.getByRole('button', { name: 'Home' })).toBeTruthy();
  } finally {
    history.replaceState(null, '', from);
  }
});
