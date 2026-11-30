import { EmptyState } from '@buffcore/admin-shell';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

// The console's views render alone, props in and UI out: test each of {{name}}'s own views like
// this, with its states (the ape-admin-screen skill). Replace this one with your first view's test.
it("renders the console's components", () => {
  render(<EmptyState title="Nothing here yet" />);
  expect(screen.getByText('Nothing here yet')).toBeTruthy();
});
