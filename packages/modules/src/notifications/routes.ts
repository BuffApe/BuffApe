import {
  getNotificationSettings,
  updateNotificationSettings,
} from '@buffcore/contracts/notifications';
import { handle } from '@buffcore/server';
import { getSettings, updateSettings } from './settings.ts';

export const routes = [
  handle(getNotificationSettings, (_req, ctx) => getSettings(ctx)),
  handle(updateNotificationSettings, ({ body }, ctx) => updateSettings(ctx, body)),
];
