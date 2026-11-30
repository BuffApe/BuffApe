// The People section of the rail: Accounts, and Profiles when the product turned `profiles` on.
import type { ProductInfo } from '../../admin-context.ts';
import type { AdminSection } from '../../registry.ts';
import { AccountsScreen } from './AccountsScreen.tsx';
import { ACCOUNTS_PATH, PROFILES_PATH } from './navigate.ts';
import { ProfilesScreen } from './ProfilesScreen.tsx';

const owner = ['owner'] as const;

export function peopleSection(product: ProductInfo): AdminSection {
  return {
    key: 'people',
    label: 'admin.rail.people',
    items: [
      {
        key: 'accounts',
        path: ACCOUNTS_PATH,
        label: 'admin.rail.accounts',
        icon: 'users',
        roles: owner,
        screen: AccountsScreen,
      },
      ...(product.features.includes('profiles')
        ? [
            {
              key: 'profiles',
              path: PROFILES_PATH,
              label: 'admin.rail.profiles',
              icon: 'user',
              roles: owner,
              screen: ProfilesScreen,
            } as const,
          ]
        : []),
    ],
  };
}
