import { affiliateRedirects } from '@buffcore/affiliates';
import { defineModule } from '@buffcore/server';

/**
 * The playground's own HTTP bridge: an affiliate's link answers a browser with a redirect and its
 * first-party cookie. An extension can't register raw HTTP, so the product does (affiliates' README).
 */
export default defineModule({
  key: 'links',
  description: "The playground's HTTP bridge for affiliate links.",
  scope: 'app',
  plugin: affiliateRedirects,
});
