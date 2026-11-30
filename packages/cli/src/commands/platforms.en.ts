// English words of platforms.ts: `ape i18n extract` reads `*.en.ts` files for the keys code uses.
export const en = {
  'platforms.unknown': 'Unknown platform "{name}". Platforms: web, ios, android.',
  'platforms.webCreate':
    '--platforms must list "web": the admin console and the web app need it. Example: --platforms web,ios',
  'platforms.webFixed': '"web" is always on and cannot be turned on or off.',
  'platforms.noList': 'No platforms list in buffcore.config.ts.',
  'platforms.noKey': 'No "{key}" to set in {file}.',
  'platforms.needId': '{platform} needs its store ID: pass --id <reverse.domain.id>',
  'platforms.badId': '"{id}" is not a store ID: use reverse-domain words such as com.acme.shop.',
  'platforms.placeholder':
    '"{id}" is the placeholder: pick your own ID, such as com.acme.shop. A store ID cannot change after the first release.',
  'platforms.locked':
    'The {platform} ID is already {current}: a store ID cannot change after the first release. Pass --force only before it.',
  'platforms.ask': 'Store ID for {platform} (reverse domain, such as com.acme.shop): ',
  'platforms.on': 'Turned on {platform}{id}.',
  'platforms.already': '{platform} is already on{id}.',
  'platforms.off': 'Turned off {platform}. Its code and its store ID in app.json stay.',
  'platforms.alreadyOff': '{platform} is already off.',
  'platforms.idIs': ' with ID {id}',
  'platforms.idFlag': 'ios or android: the store ID, e.g. com.acme.shop',
  'platforms.forceFlag': 'ios or android: replace a store ID that is not the placeholder',
  'platforms.jsonFlag': 'ios or android: one JSON result; exit 0 done, 2 refused',
};
