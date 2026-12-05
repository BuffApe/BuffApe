// ape build's words in English: `ape i18n extract` reads `*.en.ts` files for the keys code uses.
export const en = {
  'build.server.docker':
    "Docker isn't running: start Docker Desktop (or the Docker service), then run ape build server again.",
  'build.server.changed': 'Files changed since that commit stay here: deploy ships commits only.',
  'build.server.name': '{name} is not a name setup took.',
  'build.server.inspect': 'Could not read the image ID for {image}.',
  'build.server.made': 'Built {image}: {id}',
  'build.server.packages':
    'buffcore.config.ts: {problems}. Nothing was built: fix server.systemPackages, then run it again.',
  'build.server.packagesFailed':
    'The image did not build. It installs system packages ({names}): when the output above shows apt-get or "ape: the system package" failing, check those names in Debian. No image is made without them.',
  'build.server.versionsRun':
    "Could not read the system packages' versions in {image}: Docker said {cause}. Is Docker running, and is the image on this machine?",
  'build.server.label':
    "The image {image}'s ape.system-packages label names {name}, which is not a Debian package name: its system packages' versions were not read.",
  'build.server.versionsMissing':
    '{name} is not installed in {image} by that name: list each system package by its own Debian name, not one another package provides.',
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
