// `ape build android`: an APK built in Docker from the commit, so it needs nothing on the computer
// but Docker. The image is pinned by digest; Gradle's cache and pnpm's store live in named
// volumes, so the second build skips the downloads. Expo makes the native project (`expo prebuild`)
// and Gradle the APK, signed with Expo's test key unless the product gives its own keystore.
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { EXCLUDED } from '../server/build.ts';
import { workspaceOf } from '../server/deploy.ts';
import { quote, type Runner } from './runner.ts';
import { phoneLeaks } from './scan.ts';
import { addresses, type Target } from './target.ts';
import type { Step } from './web.ts';

/** React Native's Android image (Node, JDK 17, the Android SDK and NDK), v22.0, by its digest. */
export const ANDROID_IMAGE =
  'reactnativecommunity/react-native-android:v22.0@sha256:e817ea1959719c97c05adbc55348ebe21d286cec2caed1f18ad3c4b88c08cbf7';
/**
 * The named volumes: Gradle's cache, pnpm's store, and the image's Android SDK with what Gradle
 * adds to it (an NDK is a gigabyte). Docker fills an empty volume from the image, so the SDK's
 * volume is named after the image's version. Older Android builds use ape-pnpm and do not lock it.
 */
export const VOLUMES = {
  gradle: 'ape-gradle',
  pnpm: 'ape-pnpm-android-v2',
  sdk: 'ape-android-sdk-v22',
};
/** Phones (arm64) and the emulator on a PC (x86_64): half the native build of all four. */
const ARCHITECTURES = 'arm64-v8a,x86_64';
/** The product's own keystore: its path (from the product's root) and, alongside, its secrets. */
export const KEYSTORE_ENV = 'APE_ANDROID_KEYSTORE';
const SECRETS = [
  'APE_ANDROID_KEYSTORE_PASSWORD',
  'APE_ANDROID_KEY_ALIAS',
  'APE_ANDROID_KEY_PASSWORD',
];

/** The script's exit code for the step that failed, so the error names the tool to look at. */
export const STEP_EXIT = { pnpm: 81, expo: 82, gradle: 83 } as const;

/** What failed, from `docker run`'s exit code: a step of the script, or Docker itself. */
export function androidFailure(code: number | null): string {
  if (code === STEP_EXIT.pnpm)
    return "Installing the app's packages failed in Docker: see what pnpm said above (can a container reach the package registry?).";
  if (code === STEP_EXIT.expo) return 'expo prebuild failed in Docker: see what Expo said above.';
  if (code === STEP_EXIT.gradle) return 'Gradle failed in Docker: see what Gradle said above.';
  if (code === null) return 'The Android build took longer than 90 minutes: is Docker running?';
  return `Docker stopped the Android build (exit code ${code}): see what Docker said above, and check Docker Desktop is still running.`;
}

export interface AndroidPlan {
  pnpm: string;
  /** The app's folder and package name, from the workspace's root. */
  appDir: string;
  appPackage: string;
  /** The product's package: the app bundles its `buffcore.config.ts`, so its dependencies too. */
  productPackage: string;
  apk: string;
  keystore: boolean;
}

/** What runs in the container: unpack the commit, install the app's packages, prebuild, Gradle. */
export function androidScript(plan: AndroidPlan): string {
  const signing = plan.keystore
    ? ' -Pandroid.injected.signing.store.file=/keystore/release.keystore' +
      ' -Pandroid.injected.signing.store.password="$APE_ANDROID_KEYSTORE_PASSWORD"' +
      ' -Pandroid.injected.signing.key.alias="$APE_ANDROID_KEY_ALIAS"' +
      ' -Pandroid.injected.signing.key.password="$APE_ANDROID_KEY_PASSWORD"'
    : '';
  return `set -eu
mkdir -p /src && cd /src && tar -xf /ape/src.tar
npm install --global --no-fund --no-audit pnpm@${plan.pnpm} || exit ${STEP_EXIT.pnpm}
# One writer across builds. A killed or failed install leaves the store marked for recovery.
(
  flock 9 || exit ${STEP_EXIT.pnpm}
  if [ -e /pnpm/.installing ]; then rm -rf /pnpm/store || exit ${STEP_EXIT.pnpm}; fi
  touch /pnpm/.installing || exit ${STEP_EXIT.pnpm}
  pnpm install --frozen-lockfile --store-dir /pnpm/store --filter "${plan.appPackage}..." --filter "${plan.productPackage}" || exit ${STEP_EXIT.pnpm}
  rm /pnpm/.installing
) 9>/pnpm/.install.lock || exit ${STEP_EXIT.pnpm}
cd ${plan.appDir}
CI=1 pnpm exec expo prebuild --platform android --no-install || exit ${STEP_EXIT.expo}
cd android
./gradlew assembleRelease --no-daemon -PreactNativeArchitectures=${ARCHITECTURES}${signing} || exit ${STEP_EXIT.gradle}
cp app/build/outputs/apk/release/app-release.apk /out/${plan.apk}
if [ -n "\${APE_OWNER:-}" ]; then chown "$APE_OWNER" /out/${plan.apk}; fi
`;
}

/** Refuse before anything starts when Docker isn't answering. */
export function requireDocker(run: Runner, cwd: string): void {
  const info = run('docker info --format "{{.ServerVersion}}"', { cwd, capture: true, minutes: 1 });
  if (info.code !== 0)
    throw new Error(
      "Docker isn't running: the Android build runs in Docker. Start Docker Desktop (or the Docker service), then run ape build android again.",
    );
}

/** The product's keystore, when it gives one; refused without its secrets. */
function keystoreOf(root: string): string | undefined {
  const path = process.env[KEYSTORE_ENV];
  if (!path) return undefined;
  const file = resolve(root, path);
  if (!existsSync(file)) throw new Error(`${KEYSTORE_ENV} names ${file}, which doesn't exist.`);
  const missing = SECRETS.filter((name) => !process.env[name]);
  if (missing.length)
    throw new Error(`A keystore needs ${missing.join(', ')} in the environment too.`);
  return file;
}

export async function buildAndroid(target: Target, run: Runner): Promise<Step> {
  if (!target.app) throw new Error(`No Expo app in ${target.root} (app/ or apps/app/).`);
  requireDocker(run, target.root);
  const keystore = keystoreOf(target.root);
  const workspace = workspaceOf(target.root);
  const read = async (file: string) => JSON.parse(await readFile(file, 'utf8'));
  const pnpm = /^pnpm@(\d+\.\d+\.\d+)/.exec(
    (await read(join(workspace, 'package.json'))).packageManager ?? '',
  );
  if (!pnpm) throw new Error(`${workspace}/package.json must name pnpm in packageManager.`);
  if (target.changed)
    console.error(`Built from commit ${target.commit}: the changes since it stay out of the APK.`);

  const out = join(target.folder, 'android');
  await rm(out, { recursive: true, force: true });
  const leak = await phoneLeaks(target, target.app, 'android', run);
  if (leak) return { outputs: [], error: leak };
  const plan: AndroidPlan = {
    pnpm: pnpm[1] as string,
    appDir: relative(workspace, target.app).replaceAll('\\', '/') || '.',
    appPackage: (await read(join(target.app, 'package.json'))).name,
    productPackage: (await read(join(target.root, 'package.json'))).name,
    apk: `${target.name}.apk`,
    keystore: Boolean(keystore),
  };
  const dir = await mkdtemp(join(tmpdir(), 'ape-android-'));
  try {
    await writeFile(join(dir, 'build.sh'), androidScript(plan));
    const archive = `git archive --format=tar -o ${quote(join(dir, 'src.tar'))} HEAD -- . ${quote(EXCLUDED)}`;
    if (run(archive, { cwd: workspace, minutes: 5 }).code !== 0)
      return { outputs: [], error: "git archive couldn't pack the commit: see above." };
    const owner = process.getuid && process.getgid ? `${process.getuid()}:${process.getgid()}` : '';
    // The app's API address, baked into the bundle as `ape build web` and the Mac build do.
    const { api } = addresses(target.root);
    const args = [
      'docker run --rm --platform linux/amd64',
      `-v ${quote(`${dir}:/ape:ro`)}`,
      `-v ${quote(`${out}:/out`)}`,
      `-v ${VOLUMES.gradle}:/gradle -e GRADLE_USER_HOME=/gradle`,
      `-v ${VOLUMES.pnpm}:/pnpm`,
      `-v ${VOLUMES.sdk}:/opt/android`,
      ...(keystore ? [`-v ${quote(`${keystore}:/keystore/release.keystore:ro`)}`] : []),
      ...(keystore ? SECRETS.map((name) => `-e ${name}`) : []),
      ...(owner ? [`-e APE_OWNER=${owner}`] : []),
      ...(api ? [`-e EXPO_PUBLIC_API_URL=${quote(api)}`] : []),
      ANDROID_IMAGE,
      'sh /ape/build.sh',
    ];
    const { code } = run(args.join(' '), { cwd: workspace, minutes: 90 });
    if (code !== 0) return { outputs: [], error: androidFailure(code) };
    return { outputs: [join(out, plan.apk)] };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
