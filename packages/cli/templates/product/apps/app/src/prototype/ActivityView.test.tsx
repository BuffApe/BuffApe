import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import '../themes.ts';
import { PrototypeApp } from '../../../../prototype/home.tsx';
import { SceneRoute } from './scene.tsx';

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ key: 'activity', locale: 'es', mode: 'light' }),
}));

const originalUrl = location.href;
afterEach(() => history.replaceState(null, '', originalUrl));

it('shows the linked people and updates the message and balance history', () => {
  history.replaceState(null, '', '?journey=j3');
  render(<PrototypeApp embedded look={{ locale: 'en' }} />);

  expect(screen.getByText('People: 2')).toBeTruthy();
  expect(screen.getByText('Alex Rivera · Opted out')).toBeTruthy();
  expect(screen.getByText('Messages sent: 1')).toBeTruthy();
  expect(screen.getByText('Balance: $12.50')).toBeTruthy();
  expect(screen.getAllByText(/^Entry: /).map((row) => row.textContent)).toEqual([
    'Entry: $20.00',
    'Entry: -$7.50',
  ]);

  fireEvent.click(screen.getByRole('button', { name: 'Send to people who opted in' }));
  expect(screen.getByText('Messages sent: 2')).toBeTruthy();
  expect(screen.getAllByText('Sent to Mia Chen')).toHaveLength(2);
  expect(screen.queryByText('Sent to Alex Rivera')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Add a credit of $5.00' }));
  expect(screen.getAllByText(/^Entry: /).map((row) => row.textContent)).toEqual([
    'Entry: $20.00',
    'Entry: -$7.50',
    'Entry: $5.00',
  ]);
  expect(screen.getByText('Balance: $17.50')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Back to Home' }));
  expect(screen.getByText('Hello, Mia Chen')).toBeTruthy();
});

it('shows the saved activity scene with Spanish copy and currency formatting', () => {
  render(<SceneRoute />);

  const balance = new Intl.NumberFormat('es', { style: 'currency', currency: 'USD' })
    .format(12.5)
    .replace(/\s+/g, ' ');
  expect(screen.getByText('Personas: 2')).toBeTruthy();
  expect(screen.getByText('Mensajes enviados: 1')).toBeTruthy();
  expect(screen.getByText(`Saldo: ${balance}`)).toBeTruthy();
});
