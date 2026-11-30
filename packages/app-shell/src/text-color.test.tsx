import type { ColorToken } from '@buffcore/tokens';
import { Text, type TextProps } from '@buffcore/ui';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

// This package typechecks in its own project, without the UI tests' theme augmentation.
function ProductText({ color, children }: TextProps) {
  const token: ColorToken | undefined = color;
  return <Text color={token}>{children}</Text>;
}

it('forwards an optional Text color as a semantic token without a theme augmentation', () => {
  render(<ProductText color="text-muted">Details</ProductText>);
  expect(screen.getByText('Details').style.color).toBeTruthy();
});
