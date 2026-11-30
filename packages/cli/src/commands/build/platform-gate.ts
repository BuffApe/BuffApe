// Before a phone build: the platform must be in the product's list, and a store build needs the
// product's own store ID, not the placeholder (a store ID cannot change after the first release).
import { loadProduct } from '../../project.ts';
import { hasApp, isPlaceholder, storeIdOf } from '../store-id.ts';
import { KEYSTORE_ENV } from './android.ts';
import { builderOf } from './ios.ts';
import { t } from './server-text.ts';

interface GateOptions {
  builder?: string;
  local?: boolean;
  simulator?: boolean;
}

/** Throw the one-line fix when an ios or android build should not run. */
export async function platformGate(root: string, platform: 'ios' | 'android', o: GateOptions) {
  if (!(await loadProduct(root)).platforms.includes(platform))
    throw new Error(t('build.notListed', { platform }));
  // A test build is not a store build: Android without a keystore, iOS for the simulator.
  const store =
    platform === 'ios'
      ? !(o.simulator && builderOf(o) === 'mac')
      : Boolean(process.env[KEYSTORE_ENV]);
  if (!store || !hasApp(root)) return;
  const id = await storeIdOf(root, platform);
  if (!isPlaceholder(id)) return;
  const name = t(platform === 'ios' ? 'build.nounIos' : 'build.nounAndroid');
  throw new Error(t(id ? 'build.placeholder' : 'build.noId', { name, id: id ?? '', platform }));
}
