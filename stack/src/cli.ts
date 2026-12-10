import { join } from 'node:path';

export type Interact = (
  command: string,
  args: readonly string[],
  cwd: string,
  env?: Readonly<Record<string, string>>
) => number;

export interface Io {
  readonly folder: string;
  readonly home: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly interact: Interact;
  readonly has: (path: string) => boolean;
  readonly read: (path: string) => string | undefined;
  readonly write: (text: string) => void;
}

export const files = ['compose.yaml', 'compose.local.yaml'] as const;
export const resources = 'observability';

const mail = ['--profile', 'notifications'] as const;
const mailServices = ['notifications-api', 'notifications-postgres'] as const;

export const testKey = [
  '.config',
  'zigordev',
  'firebase',
  'zigordev-test.service-account.json',
] as const;

const keyFile = join('~', ...testKey);

const pushLines = {
  set: 'Push: notifications signs in to Firebase with the key that FCM_TEST_KEY holds.',
  file: `Push: notifications signs in to Firebase with the key in ${keyFile}.`,
  none: `Push: notifications has no key, so every push fails as not_configured. The key of the test project goes in ${keyFile}.`,
} as const;

export const addresses = [
  ['http://grafana.localhost', 'Grafana: the logs, traces and metrics of every app'],
  ['http://mail.localhost', 'Mailpit: every email sent on this laptop'],
  ['http://traefik.localhost', 'Traefik: the routes it knows'],
  ['http://alloy.localhost', 'Alloy: what it receives and where it sends it'],
] as const;

const usage = [
  'Usage: zigordev-stack up [--without notifications]',
  '       zigordev-stack down',
  '       zigordev-stack reset',
  '',
  'up     Starts the shared services and waits until each one is healthy.',
  "       It then sets up Kafka's topics and users, pushes the dashboards",
  '       and the alert rules to the local Grafana, and starts notifications,',
  "       which delivers every app's email to Mailpit, and its push through",
  '       the test project of Firebase when ~/.config/zigordev/firebase holds',
  '       its key.',
  '       When the services are running already, it changes nothing.',
  '       --without notifications stops the shared copy of notifications',
  '       instead, for work on notifications itself.',
  'down   Stops them and keeps their data.',
  'reset  Stops them, deletes their data and starts them again.',
  '',
].join('\n');

function command(...args: readonly string[]): readonly string[] {
  return ['compose', ...files.flatMap((file) => ['--file', file]), ...args];
}

function compose(io: Io, ...args: readonly string[]): number {
  return io.interact('docker', command(...args), io.folder);
}

function startMail(io: Io): { code: number; key: keyof typeof pushLines } {
  const args = command(
    ...mail,
    'up',
    '--detach',
    '--wait',
    '--wait-timeout',
    '300',
    mailServices[0]
  );
  if ((io.env.FCM_TEST_KEY ?? '').trim() !== '') {
    return { code: io.interact('docker', args, io.folder), key: 'set' };
  }
  const key = io.read(join(io.home, ...testKey))?.trim() ?? '';
  if (key === '') {
    return { code: io.interact('docker', args, io.folder), key: 'none' };
  }
  return { code: io.interact('docker', args, io.folder, { FCM_TEST_KEY: key }), key: 'file' };
}

function up(io: Io, withMail: boolean): number {
  if (!io.has(join(io.folder, resources, 'folder.json'))) {
    io.write(
      `zigordev-stack: the dashboard files are missing from ${join(io.folder, resources)}. In the platform repo, \`pnpm build\` writes them\n`
    );
    return 1;
  }
  const started = compose(io, 'up', '--detach', '--wait', '--wait-timeout', '300');
  if (started !== 0) {
    io.write(
      'zigordev-stack: not every shared service became healthy. The lines above name the one that did not\n'
    );
    return started;
  }
  const setUp = compose(io, 'run', '--rm', 'kafka-setup');
  if (setUp !== 0) {
    io.write(
      "zigordev-stack: the services are up, but Kafka's topics and users could not be set up. The lines above say why\n"
    );
    return setUp;
  }
  const pushed = compose(io, 'run', '--rm', 'gcx');
  if (pushed !== 0) {
    io.write(
      'zigordev-stack: the services are up, but the dashboards and the alert rules could not be pushed. The lines above say why\n'
    );
    return pushed;
  }
  let push: string | undefined;
  if (withMail) {
    const mailing = startMail(io);
    if (mailing.code !== 0) {
      io.write(
        'zigordev-stack: the services are up, but notifications did not become healthy. The lines above say why\n'
      );
      return mailing.code;
    }
    push = pushLines[mailing.key];
  } else {
    const stopped = compose(io, ...mail, 'stop', ...mailServices);
    if (stopped !== 0) {
      io.write(
        'zigordev-stack: the services are up, but the shared copy of notifications could not be stopped. The lines above say why\n'
      );
      return stopped;
    }
  }
  const width = Math.max(...addresses.map(([address]) => address.length)) + 2;
  io.write(
    [
      'The shared services are up:',
      ...addresses.map(([address, what]) => `  ${address.padEnd(width)}${what}`),
      ...(push === undefined ? [] : ['', push]),
      '',
    ].join('\n')
  );
  return 0;
}

function reset(io: Io): number {
  const code = compose(io, ...mail, 'down', '--volumes');
  return code === 0 ? up(io, true) : code;
}

export function main(args: readonly string[], io: Io): number {
  const [command, ...rest] = args;
  if (
    command === 'up' &&
    rest.length === 2 &&
    rest[0] === '--without' &&
    rest[1] === 'notifications'
  ) {
    return up(io, false);
  }
  if (rest.length === 0) {
    if (command === 'up') {
      return up(io, true);
    }
    if (command === 'down') {
      return compose(io, ...mail, 'down');
    }
    if (command === 'reset') {
      return reset(io);
    }
  }
  io.write(usage);
  return 2;
}
