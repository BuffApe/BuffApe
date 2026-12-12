import { defineEntity, p, primaryId } from '@buffcore/db';

/**
 * The public site's settings, one row a key: today only `share_image`, the upload a page's share
 * card shows when the page names none (`set_share_image`).
 */
export const SettingEntity = defineEntity({
  name: 'PublishSetting',
  tableName: 'publish_settings',
  properties: {
    id: primaryId(),
    key: p.text().unique(),
    value: p.text(),
  },
});

export const seoEntities = [SettingEntity];
