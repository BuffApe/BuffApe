// The shell steps `ape server setup` runs on the server, as root, read from SSH's input. Each
// step is safe to run again. The settings file arrives before, on its own (`uploadEnvCommand`),
// so no secret is ever in this script, on a command line or in a log. The script is the shell's
// input, so a command that could read input reads /dev/null instead (or it would read the rest).
import { builtImage } from '../services/compose.ts';
import { caddyfile } from './caddyfile.ts';
import { composeFile, cronFile, type ServerPlan, stackDir } from './files.ts';

/** Where the settings land first: written by root with nothing readable by others. */
export const envUpload = (name: string) => `${stackDir(name)}/.env.new`;

/** The command whose input is the settings file: straight into a file only root reads. */
export function uploadEnvCommand(name: string): string {
  return `sudo install -d -m 755 ${stackDir(name)} && sudo sh -c 'umask 077 && cat > ${envUpload(name)}'`;
}

/** The command that runs the script below. */
export const SCRIPT_COMMAND = 'sudo bash -s';

/** A firewall rule (as `ufw show added` lists it) that already lets SSH in, from anywhere or not. */
export const SSH_RULE = '^ufw (allow|limit)( .*)? (22(/tcp)?|port 22( proto tcp)?|OpenSSH)$';

/** Write a file as it is (a quoted heredoc expands nothing). */
const write = (path: string, text: string) => `cat > ${path} <<'APE_FILE'\n${text}APE_FILE`;

/** Where setup's SSH settings go: first in sshd_config.d, so they win over later files. */
export const SSHD_FILE = '/etc/ssh/sshd_config.d/00-ape.conf';

/**
 * SSH: keys only, never a password, and no root login. When setup itself came in as root, root
 * keeps signing in with a key, or the next setup or deploy could not get in. Checked with `sshd -t`
 * before it is reloaded (a refused file is removed); a reload never ends a session.
 */
export const SSH_STEP = `# SSH: keys only and no root login. A root session keeps root's key login, so it can come back.
login=\${SUDO_USER:-root}
if [ "$login" = root ]; then root_login=prohibit-password; else root_login=no; fi
install -d -m 755 /etc/ssh/sshd_config.d
printf '%s\\n' '# From ape server setup: keys only, no root login (run setup again to change this).' \\
  'PasswordAuthentication no' 'KbdInteractiveAuthentication no' "PermitRootLogin $root_login" > ${SSHD_FILE}
chmod 644 ${SSHD_FILE}
if ! sshd -t; then
  rm -f ${SSHD_FILE}
  echo "sshd refused the new SSH settings: nothing about SSH was changed." >&2
  exit 1
fi
if systemctl is-active --quiet ssh; then systemctl reload ssh; fi
if ! sshd -T 2>/dev/null | grep -qx 'passwordauthentication no'; then
  echo "Warning: this server's sshd_config does not read sshd_config.d, so passwords still work: set PasswordAuthentication no there." >&2
fi
if [ "$root_login" = no ]; then
  echo "SSH: keys only, no root login."
else
  echo "SSH: keys only. Setup came in as root, so root still signs in with a key: run setup as a user with sudo to turn that off."
fi

# Security updates install themselves every day (Ubuntu's unattended-upgrades: security only).
if ! dpkg -s unattended-upgrades >/dev/null 2>&1; then
  apt-get -qq -o DPkg::Lock::Timeout=300 install -y unattended-upgrades </dev/null >/dev/null
fi
printf '%s\\n' 'APT::Periodic::Update-Package-Lists "1";' 'APT::Periodic::Unattended-Upgrade "1";' > /etc/apt/apt.conf.d/20auto-upgrades
echo "Security updates: installed every day."`;

export function setupScript(plan: ServerPlan): string {
  const dir = stackDir(plan.name);
  const cron = `/etc/cron.d/${plan.name}`;
  // The web app's own port, when it isn't 443 (by default 8443, beside the console's address).
  const appPort = plan.web && plan.appOrigin ? new URL(plan.appOrigin).port : '';
  return `# ape server setup for ${plan.name}: plain steps, each safe to run again.
set -eu
export DEBIAN_FRONTEND=noninteractive
dir=${dir}

. /etc/os-release
if [ "\${ID:-}" != ubuntu ]; then
  echo "ape server setup needs Ubuntu 24.04 or later; this server runs \${PRETTY_NAME:-something else}." >&2
  exit 1
fi

# Docker, the firewall and cron from Ubuntu's own packages. Installed once and never upgraded
# here, since an upgrade restarts the running stack; Ubuntu's security updates still reach them.
if ! dpkg -s docker.io docker-compose-v2 ufw cron >/dev/null 2>&1; then
  echo "Installing Docker..."
  apt-get -qq -o DPkg::Lock::Timeout=300 update
  apt-get -qq -o DPkg::Lock::Timeout=300 install -y docker.io docker-compose-v2 ufw cron >/dev/null
fi
if ! systemctl enable --now docker cron >/dev/null 2>&1; then
  echo "Docker or cron did not start: see systemctl status docker cron" >&2
  exit 1
fi
echo "Docker $(docker version --format '{{.Server.Version}}') with Compose $(docker compose version --short)."

# The firewall lets in SSH, 80 and 443 (and the web app's port), nothing else. A rule already
# letting SSH in is kept (it may allow only your network); without one, port 22 opens before the
# firewall turns on.
if ! ufw show added | grep -Eq '${SSH_RULE}'; then
  ufw allow 22/tcp >/dev/null
fi
ufw allow 80/tcp >/dev/null
ufw allow 443 >/dev/null
${appPort ? `ufw allow ${appPort} >/dev/null\n` : ''}ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw --force enable >/dev/null
echo "Firewall on: SSH, 80 and 443${appPort ? ` and ${appPort} (the web app)` : ''} in, nothing else."

${SSH_STEP}

# The stack's folder. The settings and secrets, uploaded just before, are .env: only root reads it.
install -d -m 755 "$dir" "$dir/admin" "$dir/app"
mv -f "$dir/.env.new" "$dir/.env"
chmod 600 "$dir/.env"
${write('"$dir/compose.yml"', composeFile(plan))}
${write('"$dir/Caddyfile"', caddyfile(plan))}
${write(cron, cronFile(plan))}
chmod 644 "$dir/compose.yml" "$dir/Caddyfile" ${cron}
echo "Wrote $dir/compose.yml, $dir/Caddyfile, $dir/.env (root only) and ${cron}."

# Postgres, Redis and Caddy start now; the product's services start with ape deploy. Once the
# product is deployed, running setup again restarts them with what changed.
cd "$dir"
docker compose up -d --wait --quiet-pull postgres redis caddy
if ! docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile </dev/null >/dev/null 2>&1; then
  echo "Caddy refused its configuration: see docker compose -f $dir/compose.yml logs caddy" >&2
  exit 1
fi
if docker image inspect ${loaded(plan).join(' ')} >/dev/null 2>&1; then
  docker compose up -d --wait --quiet-pull --remove-orphans
else
  echo "The product's services start with its next ape deploy."
fi
echo "Postgres, Redis and Caddy are running."
`;
}

/** The images ape deploy loads: the product's, and one per container built from a Dockerfile. */
const loaded = (plan: ServerPlan) => [
  plan.name,
  ...(plan.containers ?? []).filter((c) => c.build).map((c) => builtImage(plan.name, c.name)),
];
