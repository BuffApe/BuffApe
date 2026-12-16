import { fireEvent, screen } from '@testing-library/react';

/** Opens the Prototype step's folded manual tools (save, check, record), as a person would. */
export function openPrototypeDetails() {
  for (const button of screen.queryAllByRole('button', { name: /^(Details|Detalles)$/ })) {
    if (button.getAttribute('aria-expanded') === 'false') fireEvent.click(button);
  }
}
