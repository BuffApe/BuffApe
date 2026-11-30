// ape build's words in English: `ape i18n extract` reads `*.en.ts` files for the keys code uses.
export const en = {
  'build.server.docker':
    "Docker isn't running: start Docker Desktop (or the Docker service), then run ape build server again.",
  'build.server.changed': 'Files changed since that commit stay here: deploy ships commits only.',
  'build.server.name': '{name} is not a name setup took.',
  'build.server.inspect': 'Could not read the image ID for {image}.',
  'build.server.made': 'Built {image}: {id}',
  'build.server.flags': '--local, --builder and --simulator are for ape build ios only.',
  'build.server.platformOnly': '--platform is for ape build server only.',
  'build.server.platform': 'server only: the image platform (default: linux/amd64)',
  'build.targets': 'web (the default), android, ios or server',
  'build.description':
    "Build the product from the commit checked out into dist/build-<commit>/: web (the app's web export and the admin console), android (an APK, in Docker) or ios (BuffApe's cloud, Expo's build service or your own Mac: --builder); server builds Docker images without shipping them",
  'build.notListed':
    "{platform} is not in this product's platforms: run ape enable {platform} --id <reverse.domain.id>",
  'build.nounIos': 'iOS bundle ID',
  'build.nounAndroid': 'Android package name',
  'build.placeholder':
    'The {name} is still {id}: a store ID cannot change after the first release. Run ape enable {platform} --id <reverse.domain.id>',
  'build.noId':
    'The {name} is not set in apps/app/app.json: a store ID cannot change after the first release. Run ape enable {platform} --id <reverse.domain.id>',
  'build.unknown': 'There is no "{name}" build: ape build web, android, ios or server.',
};
