import { WaitlistScreen } from '@buffcore/waitlist/app';
import product from '../../../buffcore.config.ts';

/** The public launch page and status page (`_layout.tsx` shows it without sign-in). */
export default function Waitlist() {
  return <WaitlistScreen productName={product.name} />;
}
