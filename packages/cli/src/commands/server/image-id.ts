import childProcess, { type ChildProcess } from 'node:child_process';

/** Inspect a local image, or read manifest.json from its local docker-save stream. */
export type ImageReader = (args: string[]) => string | Promise<string>;

// Both parsers accept Docker's classic filename and containerd's OCI blob path, exactly.
const CONFIG_FILE = '(blobs/sha256/)?([a-f0-9]{64})([.]json)?';
const DIGEST = '^sha256:[a-f0-9]{64}$';

/**
 * The config digest survives both image stores and save/load. Classic inspect already names
 * it; containerd's Id names a manifest/index, so read the config path in save's manifest.json.
 * The server's shell below mirrors this rule using these same patterns.
 */
export async function imageIdOf(ref: string, read: ImageReader = readImage): Promise<string> {
  const [image] = JSON.parse(await read(['image', 'inspect', ref]));
  let id = image?.Id;
  if (image?.Descriptor) {
    const entries = JSON.parse(await read(['image', 'save', ref]));
    if (!Array.isArray(entries) || entries.length !== 1) throw new Error('image config');
    const config = entries[0]?.Config;
    if (typeof config !== 'string') throw new Error('image config');
    const match = new RegExp(`^${CONFIG_FILE}$`).exec(config);
    id = match ? `sha256:${match[2]}` : '';
  }
  if (typeof id !== 'string' || !new RegExp(DIGEST).test(id)) throw new Error('image config');
  return id;
}

/** Only local Docker reads. Stream layers past tar; never buffer or write the image to disk. */
async function readImage(args: string[]): Promise<string> {
  const { execFileSync, spawn } = childProcess;
  if (args[1] === 'inspect')
    return execFileSync('docker', args, {
      encoding: 'utf8',
      timeout: 60_000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  const save = spawn('docker', args, { stdio: ['ignore', 'pipe', 'ignore'] });
  const tar = spawn('tar', ['-xOf', '-', 'manifest.json'], { stdio: ['pipe', 'pipe', 'ignore'] });
  const timer = setTimeout(() => {
    save.kill();
    tar.kill();
  }, 60_000);
  const chunks: Buffer[] = [];
  tar.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
  tar.stdin.on('error', () => {});
  save.stdout.pipe(tar.stdin);
  const ended = (child: ChildProcess) =>
    new Promise<void>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error('image config'))));
    });
  try {
    await Promise.all([ended(save), ended(tar)]);
    return Buffer.concat(chunks).toString('utf8');
  } finally {
    clearTimeout(timer);
    save.kill();
    tar.kill();
  }
}

/** The same rule in shell: SSH deploy's server needs Docker and tar, without a host Node. */
export function configIdScript(ref: string): string {
  const quoted = `'${ref.replaceAll("'", "'\\''")}'`;
  return `(\nimage_id=$(docker image inspect --format '{{if .Descriptor}}containerd{{else}}{{.Id}}{{end}}' ${quoted} 2>/dev/null) || exit 1
if [ "$image_id" = containerd ]; then
  config_manifest=$(docker image save ${quoted} | tar -xOf - manifest.json) || exit 1
  [ "$(printf '%s' "$config_manifest" | grep -o '"Config"' | wc -l)" -eq 1 ] || exit 1
  image_id=$(printf '%s' "$config_manifest" | tr -d '\\n' | sed -nE 's|.*"Config"[[:space:]]*:[[:space:]]*"${CONFIG_FILE}".*|sha256:\\2|p')
fi
printf '%s\\n' "$image_id" | grep -E '${DIGEST}'
)`;
}
