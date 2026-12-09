import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../host/root', import.meta.url));
const scripts = join(root, 'usr/local/sbin');
const units = join(root, 'etc/systemd/system');
const setup = readFileSync(join(scripts, 'platform-setup'), 'utf8');

function filesIn(dir: string, suffix = ''): string[] {
  return readdirSync(dir).filter(
    (name) => name.endsWith(suffix) && statSync(join(dir, name)).isFile()
  );
}

describe('the files of the host', () => {
  it.each(filesIn(scripts))('%s is a bash script that parses and can run', (name) => {
    const path = join(scripts, name);
    expect(readFileSync(path, 'utf8').startsWith('#!/usr/bin/env bash\nset -euo pipefail\n')).toBe(
      true
    );
    expect(statSync(path).mode & 0o111).not.toBe(0);
    expect(spawnSync('bash', ['-n', path]).status).toBe(0);
  });

  it.each(filesIn(units, '.timer'))('%s has its service, and the setup switches it on', (timer) => {
    const service = timer.replace(/\.timer$/, '.service');
    expect(filesIn(units)).toContain(service);
    expect(setup).toMatch(new RegExp(`systemctl enable --now .*${timer.replace('.', '\\.')}`));
  });

  it('runs every ExecStart that names a script of the host from /usr/local/sbin', () => {
    for (const unit of filesIn(units)) {
      const text = readFileSync(join(units, unit), 'utf8');
      for (const match of text.matchAll(/^ExecStart=(\/usr\/local\/sbin\/\S+)/gm)) {
        expect(filesIn(scripts)).toContain(match[1]?.replace('/usr/local/sbin/', ''));
      }
    }
  });

  it('keeps every Docker volume on the data disk, and Docker waits for it', () => {
    const dropIn = readFileSync(join(units, 'docker.service.d/data-disk.conf'), 'utf8');
    expect(dropIn).toContain('RequiresMountsFor=/var/lib/docker/volumes');
    const volumes = readFileSync(join(units, 'var-lib-docker-volumes.mount'), 'utf8');
    expect(volumes).toContain('What=/srv/data/docker-volumes');
    expect(volumes).toContain('Requires=srv-data.mount');
    const disk = readFileSync(join(units, 'srv-data.mount'), 'utf8');
    expect(disk).toContain('What=/dev/disk/by-label/platform-data');
    expect(disk).toContain('Requires=platform-data-disk.service');
  });

  it("takes Docker from Docker's own repository, one major version at a time", () => {
    const source = readFileSync(join(root, 'etc/apt/sources.list.d/docker.sources'), 'utf8');
    expect(source).toContain('URIs: https://download.docker.com/linux/ubuntu');
    expect(source).toContain('Signed-By: /etc/apt/keyrings/docker.asc');
    const pins = readFileSync(join(root, 'etc/apt/preferences.d/docker'), 'utf8');
    expect(pins).toContain('Pin: version 5:29.*');
    expect(setup).toContain('docker-ce docker-ce-cli containerd.io docker-compose-plugin');
  });

  it("downloads Docker's signing key at the first boot, checked against its pinned hash, before apt reads Docker's repository", () => {
    expect(setup).toContain('docker_gpg_url="https://download.docker.com/linux/ubuntu/gpg"');
    expect(setup).toMatch(/docker_gpg_sha256="[0-9a-f]{64}"/);
    expect(setup).toContain(
      'install_pinned "$docker_gpg_url" "$docker_gpg_sha256" /etc/apt/keyrings/docker.asc 0644'
    );
    expect(setup.indexOf('install_pinned "$docker_gpg_url"')).toBeLessThan(
      setup.indexOf('apt_get update')
    );
    expect(existsSync(join(root, 'etc/apt/keyrings/docker.asc'))).toBe(false);
  });

  it("installs the security updates and Docker's own updates by itself", () => {
    const updates = readFileSync(
      join(root, 'etc/apt/apt.conf.d/52platform-unattended-upgrades'),
      'utf8'
    );
    expect(updates).toContain('APT::Periodic::Unattended-Upgrade "1";');
    expect(updates).toMatch(/"origin=Docker,archive=\$\{distro_codename\}";/);
    expect(updates).toContain('Unattended-Upgrade::Automatic-Reboot "true";');
  });

  it('keeps container logs small, and the containers running while Docker updates itself', () => {
    const daemon = JSON.parse(readFileSync(join(root, 'etc/docker/daemon.json'), 'utf8'));
    expect(daemon['live-restore']).toBe(true);
    expect(daemon['log-driver']).toBe('local');
    expect(daemon['log-opts']).toEqual({ 'max-size': '10m', 'max-file': '5' });
  });

  it('holds the generation of the host as a whole number, which a pull request raises to rebuild it on purpose', () => {
    expect(readFileSync(join(root, 'etc/platform/generation'), 'utf8')).toMatch(/^[1-9]\d*\n$/);
  });

  it('closes the SSH server, so a shell arrives through AWS Systems Manager only', () => {
    expect(setup).toContain('systemctl mask ssh.service ssh.socket');
  });

  it('installs what a deploy needs: git, jq, the AWS CLI from its snap, and docker-rollout at one commit', () => {
    expect(setup).toMatch(/docker-compose-plugin git jq$/m);
    expect(setup).toContain('snap install aws-cli --classic --channel=v2/stable');
    expect(setup).toMatch(
      /rollout_url="https:\/\/raw\.githubusercontent\.com\/wowu\/docker-rollout\/[0-9a-f]{40}\/docker-rollout"/
    );
    expect(setup).toMatch(/rollout_sha256="[0-9a-f]{64}"/);
    expect(setup).toContain(
      'install_pinned "$rollout_url" "$rollout_sha256" "$plugins/docker-rollout" 0755'
    );
  });

  it('brings back the recorded deploys once Docker runs, and the setup switches that on', () => {
    const unit = readFileSync(join(units, 'platform-redeploy.service'), 'utf8');
    expect(unit).toContain('ExecStart=/usr/local/sbin/platform-deploy --redeploy-recorded');
    expect(unit).toContain('Requires=docker.service');
    expect(unit).toContain('After=network-online.target docker.service');
    expect(setup.trimEnd().endsWith('\nbring_back_deploys')).toBe(true);
  });

  it('marks the end of the setup before it brings deploys back, so a deploy that arrives early waits for it', () => {
    const marker = setup.indexOf('> /var/lib/platform/setup-done');
    expect(marker).toBeGreaterThan(setup.indexOf('docker-compose-plugin git jq'));
    expect(marker).toBeLessThan(setup.lastIndexOf('\nbring_back_deploys'));
  });

  it('looks for the same file as the restart that ends a first boot', () => {
    const userData = readFileSync(new URL('../infra/host/user_data.tf', import.meta.url), 'utf8');
    expect(userData).toMatch(/mode\s*=\s*"reboot"/);
    expect(userData).toMatch(/condition\s*=\s*"test -f \/var\/run\/reboot-required"/);
    expect(setup).toContain('PLATFORM_REBOOT_REQUIRED_FILE:-/var/run/reboot-required}');
  });
});

describe('the bring-back at the end of the setup', () => {
  const helper = setup.match(/^bring_back_deploys\(\) \{\n[\s\S]*?^\}\n/m)?.[0] ?? '';
  let work: string;

  function standIn(name: string, body: string[]) {
    const path = join(work, 'bin', name);
    writeFileSync(
      path,
      [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        `echo "$*" >> "$WORK/${name}.log"`,
        ...body,
        '',
      ].join('\n')
    );
    chmodSync(path, 0o755);
  }

  beforeEach(() => {
    work = mkdtempSync(join(tmpdir(), 'host-bring-back-'));
    mkdirSync(join(work, 'bin'));
    standIn('systemctl', []);
    standIn('sleep', []);
    standIn('pgrep', [
      'left="$(cat "$WORK/deploys")"',
      'if [ "$left" -gt 0 ]; then',
      '  echo $((left - 1)) > "$WORK/deploys"',
      '  exit 0',
      'fi',
      'exit 1',
    ]);
  });

  afterEach(() => {
    rmSync(work, { recursive: true, force: true });
  });

  function bringBack(options: { restart: boolean; deploys?: number; wait?: number }) {
    if (options.restart) {
      writeFileSync(join(work, 'reboot-required'), '*** System restart required ***\n');
    }
    writeFileSync(join(work, 'deploys'), `${options.deploys ?? 0}\n`);
    const result = spawnSync('bash', ['-c', `set -euo pipefail\n${helper}bring_back_deploys\n`], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${join(work, 'bin')}:${process.env.PATH ?? ''}`,
        WORK: work,
        PLATFORM_REBOOT_REQUIRED_FILE: join(work, 'reboot-required'),
        ...(options.wait === undefined ? {} : { PLATFORM_SETUP_DEPLOY_WAIT: String(options.wait) }),
      },
    });
    const log = (name: string) =>
      existsSync(join(work, `${name}.log`)) ? readFileSync(join(work, `${name}.log`), 'utf8') : '';
    return {
      code: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      systemctl: log('systemctl'),
      pgrep: log('pgrep'),
      sleep: log('sleep'),
    };
  }

  it('is one helper that the setup defines once', () => {
    expect(helper).toContain('systemctl enable platform-redeploy.service');
    expect(setup.match(/^bring_back_deploys\(\) \{$/gm)).toHaveLength(1);
  });

  it('brings the deploys back at once when no update of the first boot needs a restart', () => {
    const result = bringBack({ restart: false });
    expect(result.code).toBe(0);
    expect(result.systemctl).toBe(
      'enable platform-redeploy.service\nstart platform-redeploy.service\n'
    );
    expect(result.pgrep).toBe('');
    expect(result.stdout).toBe('');
  });

  it('leaves the deploys to the boot after the restart when an update needs one', () => {
    const result = bringBack({ restart: true });
    expect(result.code).toBe(0);
    expect(result.systemctl).toBe('enable platform-redeploy.service\n');
    expect(result.pgrep).toBe('-f /usr/local/sbin/platform-deploy\n');
    expect(result.sleep).toBe('');
    expect(result.stdout).toBe(
      'An update of this first boot needs a restart, so the deploys come back after it\n'
    );
  });

  it('lets a deploy in progress end before the restart, so the pipeline that sent it does not lose it', () => {
    const result = bringBack({ restart: true, deploys: 2 });
    expect(result.code).toBe(0);
    expect(result.systemctl).toBe('enable platform-redeploy.service\n');
    expect(result.pgrep.split('\n').filter(Boolean)).toHaveLength(3);
    expect(result.sleep).toBe('5\n5\n');
    expect(result.stdout).toBe(
      [
        'An update of this first boot needs a restart, so the deploys come back after it',
        'Waiting for the deploys in progress to end before the restart',
        '',
      ].join('\n')
    );
    expect(result.stderr).toBe('');
  });

  it('restarts anyway when a deploy outlasts the wait, and says so', () => {
    const result = bringBack({ restart: true, deploys: 100, wait: 10 });
    expect(result.code).toBe(0);
    expect(result.systemctl).toBe('enable platform-redeploy.service\n');
    expect(result.sleep).toBe('5\n5\n');
    expect(result.stderr).toBe(
      'A deploy still runs after 10 seconds, so the host restarts anyway\n'
    );
  });

  it('waits 20 minutes at most, more than the 15 minutes a deploy command may run', () => {
    expect(helper).toContain('PLATFORM_SETUP_DEPLOY_WAIT:-1200}');
    const documents = readFileSync(
      new URL('../infra/deploy/documents.tf', import.meta.url),
      'utf8'
    );
    expect(documents).toMatch(/timeoutSeconds\s*=\s*"900"/);
  });
});

describe('the pinned download of the setup', () => {
  const helper = setup.match(/^install_pinned\(\) \{\n[\s\S]*?^\}\n/m)?.[0] ?? '';
  const body = 'a file as its publisher serves it\n';
  let work: string;

  beforeEach(() => {
    work = mkdtempSync(join(tmpdir(), 'host-setup-'));
    mkdirSync(join(work, 'bin'));
    writeFileSync(
      join(work, 'bin', 'curl'),
      [
        '#!/usr/bin/env bash',
        'set -euo pipefail',
        'while [ "$#" -gt 0 ]; do',
        '  if [ "$1" = "--output" ]; then',
        '    printf %s "$FAKE_BODY" > "$2"',
        '    exit 0',
        '  fi',
        '  shift',
        'done',
        'exit 22',
        '',
      ].join('\n')
    );
    chmodSync(join(work, 'bin', 'curl'), 0o755);
  });

  afterEach(() => {
    rmSync(work, { recursive: true, force: true });
  });

  function download(sha256: string) {
    const target = join(work, 'keyrings', 'docker.asc');
    const result = spawnSync(
      'bash',
      [
        '-c',
        `set -euo pipefail\n${helper}install_pinned https://example.test/gpg ${sha256} "$TARGET" 0644\n`,
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          PATH: `${join(work, 'bin')}:${process.env.PATH ?? ''}`,
          FAKE_BODY: body,
          TARGET: target,
        },
      }
    );
    return { code: result.status, stderr: result.stderr, target };
  }

  it('is one helper that the setup defines once', () => {
    expect(helper).toContain('install -m "$mode" "$target.download" "$target"');
    expect(setup.match(/^install_pinned\(\) \{$/gm)).toHaveLength(1);
  });

  it('installs a download whose hash matches, with its mode, in a folder it makes, and leaves no partial file', () => {
    const { code, stderr, target } = download(createHash('sha256').update(body).digest('hex'));
    expect(stderr).toBe('');
    expect(code).toBe(0);
    expect(readFileSync(target, 'utf8')).toBe(body);
    expect(statSync(target).mode & 0o777).toBe(0o644);
    expect(existsSync(`${target}.download`)).toBe(false);
  });

  it('refuses a download whose hash differs, says why, and installs nothing', () => {
    const { code, stderr, target } = download('0'.repeat(64));
    expect(code).toBe(1);
    expect(stderr).toContain(`${target} does not match its pinned hash, so it is not installed`);
    expect(existsSync(target)).toBe(false);
    expect(existsSync(`${target}.download`)).toBe(false);
  });
});
