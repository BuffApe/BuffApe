# @buffcore/build-agent

Builds an Expo or React Native app for iOS on your own Mac. A small Node service takes jobs over HTTP, runs one build at a time, and keeps each job's log and files. It has no BuffCore dependency, so any project can use it. BuffCore's `ape build ios --builder mac` sends its jobs here.

## Install on a Mac

The Mac needs Xcode with its iOS platform, CocoaPods, and Node 24. It also needs the package manager your lockfile names on `PATH`: pnpm and yarn come from Corepack, npm from Node. No `sudo` is needed.

1. **The files.** Copy the package to `~/buildagent/agent`. A tarball from `pnpm pack` works:
   `mkdir -p ~/buildagent/agent && tar -xzf buffcore-build-agent-*.tgz -C ~/buildagent/agent --strip-components=1`.
2. **The token.** Run `(umask 077; openssl rand -hex 32 > ~/buildagent/token)`. Give the same token to the clients. It must be at least 32 characters.
3. **pnpm and yarn.** Run `corepack enable --install-directory ~/buildagent/bin pnpm yarn`. This leaves Node's own folder alone. Then pin the versions a project that names none gets, in the agent's own Corepack folder: `COREPACK_HOME=~/buildagent/corepack corepack install -g pnpm@9.15.4 yarn@1.22.22`. With `COREPACK_HOME` in the plist below, and the agent setting `COREPACK_DEFAULT_TO_LATEST=0`, no build fetches a package manager in the middle of a job. A project that names its own version in `packageManager` gets that one; install it the same way so it is ready.
4. **Run it at login.** Write `~/Library/LaunchAgents/com.buffcore.build-agent.plist` as below, then run `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.buffcore.build-agent.plist`. It runs as you, so Xcode and the keychain behave as they do for you.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.buffcore.build-agent</string>
  <key>ProgramArguments</key>
  <array>
    <string>/path/to/node</string>
    <string>/Users/you/buildagent/agent/bin/build-agent.mjs</string>
    <string>serve</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <!-- Where node, pod, eas and ~/buildagent/bin are. -->
    <key>PATH</key><string>/Users/you/buildagent/bin:/path/to/node/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
    <key>LANG</key><string>en_US.UTF-8</string>
    <key>LC_ALL</key><string>en_US.UTF-8</string>
    <!-- The pinned pnpm and yarn (step 3), and curl's retries (below). -->
    <key>COREPACK_HOME</key><string>/Users/you/buildagent/corepack</string>
    <key>CURL_HOME</key><string>/Users/you/buildagent</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/Users/you/buildagent/logs/agent.log</string>
  <key>StandardErrorPath</key><string>/Users/you/buildagent/logs/agent.log</string>
</dict>
</plist>
```

CocoaPods and React Native download with curl. So that a dropped connection is retried, write `retry = 5` and `retry-all-errors` on two lines in `~/buildagent/.curlrc` (the folder `CURL_HOME` names).

`build-agent serve` listens on port 4590 on every address (`--port`, `--host`). It keeps its jobs in `~/buildagent/jobs` (`--data` names another folder). It reads the token from the data folder's `token` file, or from `BUILD_AGENT_TOKEN`. If macOS's firewall is on, allow incoming connections for `node` when it asks.

**Updating:** copy the new files over `~/buildagent/agent`, then `launchctl kickstart -k gui/$(id -u)/com.buffcore.build-agent`. **Stopping:** `launchctl bootout gui/$(id -u)/com.buffcore.build-agent`.

## Engines

- **`eas-local`** runs `eas build --platform ios --local`. It signs with the credentials Expo holds for the project and uses no Expo build quota. The Mac must be signed in to Expo (`eas login`), or the job sends `EXPO_TOKEN` as a secret.
- **`simulator`** runs `expo prebuild` (skipped when the app has its own `ios/` folder), then `pod install --repo-update`, then `xcodebuild`. It makes an unsigned Release build for any Mac's simulator, with the JavaScript bundled in.

Each engine first installs the packages where the app's nearest lockfile is: `pnpm install --frozen-lockfile`, `yarn install --frozen-lockfile` or `npm ci`. Every step runs as a program and its arguments, never through a shell. A build that runs past 120 minutes is stopped.

## Parameters

A job sends its parameters as base64url JSON in the `x-build-job` header:

| Parameter | Meaning |
|---|---|
| `engine` | `eas-local` or `simulator`. Required. |
| `app` | The app's folder in the archive, relative, without `..`. Default `.`. |
| `profile` | `eas-local` only: the build profile in `eas.json`. Default: EAS's own. |
| `env` | Plain environment variables, `{ "NAME": "value" }`. |
| `secrets` | Secret environment variables. Their values never reach the job's record or an answer, and they are replaced with `[secret]` in the log. They stay on disk (mode 0600) only until the job ends. |
| `buildNumber` | CFBundleVersion, like `42` or `1.2.3`. The simulator engine writes it into the app. Both engines pass it on as `BUILD_NUMBER`, for an app config that reads it. |
| `commit` | The commit the archive was made from, for the sidecar. |

Names are `[A-Za-z_][A-Za-z0-9_]*`. At most 64 variables are allowed, the parameters may take up to 16 KB, and the archive up to 1 GB.

## The API

Every request needs `Authorization: Bearer <token>`; without it the answer is 401. Errors answer `{ "error": "…" }`.

| Request | Answer |
|---|---|
| `POST /v1/jobs` | The body is the source archive: a tar, gzipped or not (`git archive --format=tar HEAD`). The job comes back as 201. Bad parameters get 400; too large gets 413. |
| `GET /v1/jobs/:id` | The job: `state` (`queued`, `running`, `succeeded`, `failed`, `canceled`), `position` (0 while running, its place in line while waiting, `null` once ended), `createdAt`, `startedAt`, `finishedAt`, `files`. A failed job adds `exitCode`, `summary` (a sentence) and `errorLines`. |
| `GET /v1/jobs/:id/log?offset=<bytes>` | The log from that byte offset, at most 1 MB at a time. The headers `x-job-state` and `x-job-position` hold the state from before the read: once the state has ended, the log is whole. |
| `GET /v1/jobs/:id/files/:name` | A file the job made: `<App>.app.zip` (simulator) or `<App>.ipa` (eas-local), and `build.json` (`file`, `version`, `buildNumber`, `engine`, `commit`). |
| `POST /v1/jobs/:id/cancel` | Cancels a waiting or running job. Answers 409 when the job has already ended. |
| `GET /v1/health` | `{ ok, xcode, freeGb, queue: { running, queued } }`. Answers 503 when Xcode doesn't answer or less than 10 GB of disk is free. |

The queue survives restarts. A job that was running when the agent stopped comes back as failed. When a job ends, its workspace goes at once: the unpacked archive, its packages, and Xcode's and EAS's build data, which are kept inside it. Its record, log and files stay for 7 days, then they go too.

## The client

```sh
export BUILD_AGENT_URL=http://192.0.2.20:4590 BUILD_AGENT_TOKEN=…
npx build-agent submit . --engine eas-local --app apps/mobile --profile preview --out dist/ios
```

`submit` takes a folder, which it sends as `git archive` of HEAD, or an archive file. It follows the log and downloads the files into `--out`. `--env NAME=value` adds a plain variable. `--secret NAME` sends that variable's value from your environment as a secret. `--build-number` sets the build number. It exits 0 when the build is made, 1 when it fails or is canceled (saying why), and 2 when it can't run: no answer, a refused token, or a refused parameter.

From code: `buildOnAgent({ url, token }, archive, params, { out, write })` from `@buffcore/build-agent`. It answers `{ job, files }` and throws `AgentError` when the job can't run.

## License

Apache-2.0. Copyright © 2026 BuffApe. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
