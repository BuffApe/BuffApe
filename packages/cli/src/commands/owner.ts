// `ape owner add <email>`: an Owner made where the database is. On a production server that is
// the first Owner, through deploy's one-off service:
//   ssh -t <server> sudo docker compose -f /srv/<product>/compose.yml run --rm ape owner add <email>
// The password is asked for and never shown, or read from the input (a script's file), never an
// argument: a command line is kept by the shell, sudo and the process list.
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { createI18n } from '@buffcore/i18n';
import { addOwner } from '@buffcore/modules/identity';
import { findRoot, openApp } from '../project.ts';
import { consoleAddress } from './console-address.ts';
import { requireTerminal } from './extension/steps.ts';
import { en } from './owner.en.ts';

const translator = createI18n({
  catalogs: [
    {
      en,
      es: {
        'owner.stopped': '\nSe detuvo: no se añadió a nadie.',
        'owner.empty':
          'No hay contraseña: ejecuta en una terminal (ssh -t) para introducirla, o pásala por la entrada con --password-stdin, nunca como argumento.',
        'owner.password': 'Su contraseña (no se muestra): ',
        'owner.again': 'Otra vez: ',
        'owner.differ': 'Las dos contraseñas son diferentes: no se añadió a nadie.',
        'owner.added':
          '{email} es propietario. Inicia sesión en {url} con esa contraseña; la consola le pide configurar la autenticación de dos pasos con una aplicación de autenticación.',
      },
    },
  ],
});
const t = (key: string, values?: Record<string, unknown>) =>
  translator.t(new Intl.NumberFormat().resolvedOptions().locale, key, values);

export interface OwnerOptions {
  name?: string;
  another?: boolean;
  passwordStdin?: boolean;
}

type Terminal = Readable & { isTTY?: boolean };

/** One answer typed on the terminal, not shown as it is typed. */
function hidden(question: string, input: Terminal, output: Writable): Promise<string> {
  output.write(question);
  const rl = createInterface({ input, output, terminal: true });
  // readline writes each key back to the terminal: here nothing is written.
  (rl as unknown as { _writeToOutput: (text: string) => void })._writeToOutput = () => {};
  return new Promise((resolve, reject) => {
    let answered = false;
    rl.question('', (answer) => {
      answered = true;
      rl.close();
      output.write('\n');
      resolve(answer);
    });
    rl.on('SIGINT', () => rl.close());
    rl.on('close', () => answered || reject(new Error(t('owner.stopped'))));
  });
}

/** The password: typed twice on a terminal, or the first line of the input when there is none. */
export async function askPassword(
  input: Terminal = process.stdin,
  output: Writable = process.stdout,
  stdin = false,
): Promise<string> {
  if (stdin || !input.isTTY) {
    const chunks: Buffer[] = [];
    for await (const chunk of input) chunks.push(Buffer.from(chunk));
    const line = Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0] ?? '';
    if (!line) {
      throw Object.assign(new Error(t('owner.empty')), { exitCode: 2 });
    }
    return line;
  }
  const password = await hidden(t('owner.password'), input, output);
  if ((await hidden(t('owner.again'), input, output)) !== password) {
    throw new Error(t('owner.differ'));
  }
  return password;
}

export interface OwnerDeps {
  root?: string;
  open?: typeof openApp;
  password?: () => Promise<string>;
  log?: (line: string) => void;
}

/** `ape owner add`: refused when an Owner exists (unless `--another`); audited as the CLI. */
export async function ownerAdd(
  email: string,
  options: OwnerOptions,
  deps: OwnerDeps = {},
): Promise<void> {
  if (!deps.password && !options.passwordStdin) requireTerminal('--password-stdin');
  const { passwordStdin, ...input } = options;
  const {
    root = findRoot(),
    open = openApp,
    password = () => askPassword(process.stdin, process.stdout, passwordStdin),
  } = deps;
  const log = deps.log ?? console.log;
  const app = await open(root);
  try {
    const added = await addOwner(app.ctx(), { email, ...input }, password);
    const url = consoleAddress(app.env.APE_ADMIN_URL, app.product.root);
    log(t('owner.added', { email: added.email, url }));
  } finally {
    await app.close();
  }
}
