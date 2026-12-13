// The heart in the top bar (C4): what it still asks comes from the studio's server, which keeps the
// answers in the per-person community state `ape letter` and `ape star` share. Each line goes once
// done; the letter's then reads "Check your email" until the panel closes; with both done the heart
// hides for good. The only nudge is the dot after the first win, gone once the panel is opened.
// The state and handlers live in `useHeart` (heart-state.ts).
import { HeartView } from './HeartView.tsx';
import { useHeart } from './heart-state.ts';

export function HeartButton() {
  const { heart, open, sent, failed, shown, setEmail, close, toggle, onStar, onSubscribe } =
    useHeart();
  if (!heart || (!heart.on && !open)) return null;
  return (
    <HeartView
      dot={heart.dot && !open}
      onToggle={toggle}
      panel={
        open
          ? {
              star: heart.star,
              letter: sent ? 'sent' : heart.letter ? 'ask' : null,
              email: shown,
              failed,
              onEmail: setEmail,
              onStar,
              onSubscribe,
              onClose: close,
            }
          : undefined
      }
    />
  );
}
