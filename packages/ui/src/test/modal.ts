import { fireEvent } from '@testing-library/react';

/**
 * React Native Web's modal becomes the dialog (and answers Esc) once its fade-in ends. jsdom runs
 * no animations and has no AnimationEvent, so React listens for the prefixed name: end the fade by
 * hand, on each element around `inside` (the modal's own element ignores events from inside it).
 */
export function fadeIn(inside: HTMLElement): void {
  for (let el = inside.parentElement; el; el = el.parentElement) {
    fireEvent(el, new Event('webkitAnimationEnd', { bubbles: true }));
  }
}
