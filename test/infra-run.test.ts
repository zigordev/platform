import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../infra/run.sh', import.meta.url));
const account = '111122223333';
const key = 'AKIAIOSFODNN7EXAMPLE';
const stackId = '7654321';

const fakeTofu = `#!/usr/bin/env bash
dir="\${1#-chdir=}"
stack="$(basename "$dir")"
command="$2"
var="FAKE_$(echo "$stack" | tr 'a-z-' 'A-Z_')"
case "$command" in
  init)
    if [ -n "\${FAKE_CACHE_LOG:-}" ]; then
      echo "\${TF_PLUGIN_CACHE_DIR:-}" >> "$FAKE_CACHE_LOG"
    fi
    initvar="\${var}_INIT"
    exit "\${!initvar:-0}"
    ;;
  plan)
    echo "planning $stack in account ${account}"
    echo "reading the stack ${stackId}"
    echo "$*" >> "$FAKE_PLAN_ARGS"
    for arg in "$@"; do
      case "$arg" in -out=*) : > "\${arg#-out=}" ;; esac
    done
    exit "\${!var:-0}"
    ;;
  show)
    echo "the plan of $stack in account ${account} with the key ${key}"
    echo "the installation https://checks;${stackId} must be replaced"
    ;;
  apply)
    echo "apply $stack" >> "$FAKE_LOG"
    echo "$*" >> "$FAKE_APPLY_ARGS"
    echo "applied $stack in account ${account} with the key ${key}"
    echo "refreshed the stack ${stackId}"
    ;;
esac
`;

const fakeAws = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_AWS_ARGS"
if [ "\${FAKE_AWS_EXIT:-0}" != "0" ]; then
  echo "An error occurred (AccessDeniedException): arn:aws:sts::${account}:assumed-role/platform-opentofu-plan is not authorized" >&2
  exit "$FAKE_AWS_EXIT"
fi
printf '%s\\n' "\${FAKE_STACK_ID-${stackId}}"
`;

interface Run {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly summary: string;
  readonly outputs: string;
  readonly applied: string;
  readonly planArgs: string;
  readonly applyArgs: string;
  readonly awsArgs: string;
}

let work: string;

function run(mode: string, fakes: Record<string, string> = {}): Run {
  const summary = join(work, 'summary.md');
  const outputs = join(work, 'outputs.txt');
  const applied = join(work, 'applied.log');
  const planArgs = join(work, 'plan-args.log');
  const applyArgs = join(work, 'apply-args.log');
  const awsArgs = join(work, 'aws-args.log');
  for (const file of [summary, outputs, applied, planArgs, applyArgs, awsArgs]) {
    writeFileSync(file, '');
  }
  const result = spawnSync('bash', [script, mode], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${join(work, 'bin')}:${process.env.PATH ?? ''}`,
      INFRA_ROOT: join(work, 'infra'),
      GITHUB_STEP_SUMMARY: summary,
      GITHUB_OUTPUT: outputs,
      AWS_ACCOUNT_ID: account,
      FAKE_LOG: applied,
      FAKE_PLAN_ARGS: planArgs,
      FAKE_APPLY_ARGS: applyArgs,
      FAKE_AWS_ARGS: awsArgs,
      GITHUB_ACTIONS: '',
      ...fakes,
    },
  });
  return {
    code: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    summary: readFileSync(summary, 'utf8'),
    outputs: readFileSync(outputs, 'utf8'),
    applied: readFileSync(applied, 'utf8'),
    planArgs: readFileSync(planArgs, 'utf8'),
    applyArgs: readFileSync(applyArgs, 'utf8'),
    awsArgs: readFileSync(awsArgs, 'utf8'),
  };
}

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'infra-run-'));
  mkdirSync(join(work, 'bin'));
  writeFileSync(join(work, 'bin', 'tofu'), fakeTofu);
  chmodSync(join(work, 'bin', 'tofu'), 0o755);
  writeFileSync(join(work, 'bin', 'aws'), fakeAws);
  chmodSync(join(work, 'bin', 'aws'), 0o755);
  for (const stack of ['bootstrap', 'host']) {
    mkdirSync(join(work, 'infra', stack), { recursive: true });
    writeFileSync(join(work, 'infra', stack, 'providers.tf'), '');
  }
  mkdirSync(join(work, 'infra', 'notes'));
});

afterEach(() => {
  rmSync(work, { recursive: true, force: true });
});

describe('infra/run.sh and the provider cache', () => {
  it('keeps each provider once, in a cache in the home folder that it makes', () => {
    const home = join(work, 'home');
    const log = join(work, 'cache.log');
    const result = run('plan', { HOME: home, FAKE_CACHE_LOG: log });
    const cache = join(home, '.cache', 'opentofu', 'plugins');
    expect(result.code).toBe(0);
    expect(existsSync(cache)).toBe(true);
    expect(readFileSync(log, 'utf8')).toBe(`${cache}\n${cache}\n`);
  });

  it('uses the cache that TF_PLUGIN_CACHE_DIR names, when it names one', () => {
    const cache = join(work, 'shared-cache');
    const log = join(work, 'cache.log');
    const result = run('plan', { TF_PLUGIN_CACHE_DIR: cache, FAKE_CACHE_LOG: log });
    expect(result.code).toBe(0);
    expect(existsSync(cache)).toBe(true);
    expect(readFileSync(log, 'utf8')).toBe(`${cache}\n${cache}\n`);
  });
});

describe('infra/run.sh plan', () => {
  it('plans every stack, and hands only the changed stacks the pipeline applies to the apply job', () => {
    const result = run('plan', { FAKE_BOOTSTRAP: '0', FAKE_HOST: '2' });
    expect(result.code).toBe(0);
    expect(result.outputs).toBe('apply=host\n');
    expect(result.summary).toContain('### bootstrap: no changes');
    expect(result.summary).toContain(
      '### host: changes, applied after the owner approves the run on main'
    );
    expect(result.summary).not.toContain('### notes');
  });

  it('never hands the bootstrap to the apply job, and says where it is applied', () => {
    const result = run('plan', { FAKE_BOOTSTRAP: '2', FAKE_HOST: '0' });
    expect(result.code).toBe(0);
    expect(result.outputs).toBe('apply=\n');
    expect(result.summary).toContain(
      '### bootstrap: changes, applied from the laptop only, with the commands in docs/cloud-first-deploy.md'
    );
  });

  it('hides the account number in the summary, which a public pull request shows', () => {
    const result = run('plan', { FAKE_HOST: '2' });
    expect(result.summary).toContain('the plan of host in account <account>');
    expect(result.summary).not.toContain(account);
  });

  it('hides access key ids in the summary, because AWS tells anyone the account of a key id', () => {
    const result = run('plan', { FAKE_HOST: '2' });
    expect(result.summary).toContain('with the key <access key>');
    expect(result.summary).not.toContain(key);
  });

  it('fails when a plan fails, and names the stack', () => {
    const result = run('plan', { FAKE_HOST: '1' });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('The plan failed for: host');
    expect(result.summary).toContain('### host: the plan failed');
  });

  it('fails when a stack cannot even start, and shows why', () => {
    const result = run('plan', { FAKE_BOOTSTRAP_INIT: '1' });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('The plan failed for: bootstrap');
  });

  it('plans concisely, so no value read during the plan reaches the public summary', () => {
    const result = run('plan');
    const lines = result.planArgs.split('\n').filter(Boolean);
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line.split(' ')).toContain('-concise');
    }
  });

  it.each(['plan', 'drift'])(
    'runs a %s without the state lock, so a cancelled run leaves no lock behind',
    (mode) => {
      const lines = run(mode).planArgs.split('\n').filter(Boolean);
      expect(lines).toHaveLength(2);
      for (const line of lines) {
        expect(line.split(' ')).toContain('-lock=false');
        expect(line).not.toContain('-lock-timeout');
      }
    }
  );

  it('leaves no plan file behind, because a plan holds secret values in plain text', () => {
    run('plan', { FAKE_HOST: '2' });
    const left = spawnSync('find', [join(work, 'infra'), '-name', '*.tfplan'], {
      encoding: 'utf8',
    });
    expect(left.stdout).toBe('');
  });
});

describe('infra/run.sh drift', () => {
  it('passes when every stack matches its code', () => {
    expect(run('drift').code).toBe(0);
  });

  it('fails when a stack differs from its code, the bootstrap included, so GitHub emails the owner', () => {
    const result = run('drift', { FAKE_BOOTSTRAP: '2' });
    expect(result.code).toBe(1);
    expect(result.summary).toContain('### bootstrap: differs from the code');
    expect(result.stderr).toContain('differs from the code for: bootstrap');
  });
});

describe('infra/run.sh apply', () => {
  it('applies every stack but the bootstrap', () => {
    const result = run('apply');
    expect(result.code).toBe(0);
    expect(result.applied).toBe('apply host\n');
    expect(result.stdout).toContain(
      'bootstrap: applied from the laptop only, so the pipeline leaves it'
    );
  });

  it('takes the state lock, and waits up to two minutes for it', () => {
    const args = run('apply').applyArgs.split('\n').filter(Boolean);
    expect(args).toHaveLength(1);
    expect(args[0]?.split(' ')).toContain('-lock-timeout=120s');
    expect(args[0]).not.toContain('-lock=false');
  });

  it('applies concisely, so no id read or refreshed during the apply reaches the public log', () => {
    const args = run('apply').applyArgs.split('\n').filter(Boolean);
    expect(args).toHaveLength(1);
    expect(args[0]?.split(' ')).toContain('-concise');
  });

  it('hides the account number and access key ids in its log, which a public repo shows to anyone', () => {
    const result = run('apply');
    expect(result.stdout).toContain('applied host in account <account> with the key <access key>');
    expect(result.stdout).not.toContain(account);
    expect(result.stdout).not.toContain(key);
  });
});

describe("infra/run.sh and the Grafana stack's id", () => {
  it('reads the id from Parameter Store once, in the region that stores it', () => {
    expect(run('plan').awsArgs).toBe(
      'ssm get-parameters --region eu-west-1 --names /platform/GRAFANA_STACK_ID --query Parameters[].Value --output text\n'
    );
  });

  it('hides the id in the summary, where a diff can show it in an id that holds it', () => {
    const result = run('plan', { FAKE_HOST: '2' });
    expect(result.summary).toContain('the installation https://checks;<stack id> must be replaced');
    expect(result.summary).toContain('reading the stack <stack id>');
    expect(result.summary).not.toContain(stackId);
  });

  it('hides the id in the log of an apply, which a public repo shows to anyone', () => {
    const result = run('apply');
    expect(result.stdout).toContain('refreshed the stack <stack id>');
    expect(result.stdout).not.toContain(stackId);
  });

  it('asks GitHub to hide the id in every later line of the log, and only in GitHub', () => {
    expect(run('plan', { GITHUB_ACTIONS: 'true' }).stdout.split('\n')[0]).toBe(
      `::add-mask::${stackId}`
    );
    expect(run('plan').stdout).not.toContain('::add-mask::');
  });

  it('plans as before when no id is stored yet, as in a new account', () => {
    const result = run('plan', { FAKE_STACK_ID: '', FAKE_HOST: '2', GITHUB_ACTIONS: 'true' });
    expect(result.code).toBe(0);
    expect(result.outputs).toBe('apply=host\n');
    expect(result.stdout).not.toContain('::add-mask::');
  });

  it.each(['plan', 'drift', 'apply'])(
    'stops %s mode before it plans or applies anything when it cannot read the id, and hides the account in the error',
    (mode) => {
      const result = run(mode, { FAKE_AWS_EXIT: '254' });
      expect(result.code).toBe(1);
      expect(result.stderr).toContain('Cannot read /platform/GRAFANA_STACK_ID');
      expect(result.stderr).toContain('arn:aws:sts::<account>:assumed-role');
      expect(result.stderr).not.toContain(account);
      expect(result.planArgs).toBe('');
      expect(result.applyArgs).toBe('');
    }
  );

  it('stops when the parameter holds something else than a number, and never prints it', () => {
    const result = run('plan', { FAKE_STACK_ID: 'stack-7654321' });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('/platform/GRAFANA_STACK_ID does not hold a number');
    expect(`${result.stdout}${result.stderr}`).not.toContain('stack-7654321');
    expect(result.planArgs).toBe('');
  });
});

describe('infra/run.sh with no mode', () => {
  it('prints how to use it and changes nothing', () => {
    const result = run('');
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Usage: infra/run.sh plan|drift|apply');
    expect(result.applied).toBe('');
  });
});
