import type { PushPlatform } from './types.ts';

/**
 * Where neither platform file applies (Node, tests): push is not possible here. Metro never takes
 * this file: it takes `platform.web.ts` on the web and `platform.native.ts` on phones.
 */
export const platform: PushPlatform = {
  native: false,
  permission: async () => 'unsupported',
  token: async () => {
    throw new Error('Push is not possible here');
  },
  fakeToken: async () => {
    throw new Error('Push is not possible here');
  },
  onOpen: () => () => undefined,
};
