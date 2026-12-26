import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  alerts,
  budgetShareAllowed,
  cloudAlerts,
  freeLimitShareAllowed,
  oldestDumpAllowed,
  oldestRestoreTestAllowed,
  slowestAllowed,
} from './alerts.ts';
import { appPanels, freeLimits, platformPanels, slowByDesign, usagePanels } from './dashboards.ts';
import { lokiUid, severities } from './resources.ts';

const runbookFolder = fileURLToPath(new URL('../../docs/runbooks/', import.meta.url));
const outsideChecks = fileURLToPath(new URL('../../infra/grafana/checks.tf', import.meta.url));
const routing = fileURLToPath(new URL('../../infra/grafana/locals.tf', import.meta.url));

const every = [...alerts, ...cloudAlerts];

function alert(uid: string) {
  const found = every.find((candidate) => candidate.uid === uid);
  if (found === undefined) {
    throw new Error(`no alert named ${uid}`);
  }
  return found;
}

describe('the alerts', () => {
  it('are sixteen, each with a name of its own', () => {
    expect(alerts.map((one) => one.uid)).toEqual([
      'app-answers-with-errors',
      'app-is-slow',
      'host-is-filling-up',
      'backup-is-too-old',
      'restore-test-is-too-old',
      'telemetry-went-silent',
      'container-logs-stopped',
      'kafka-broker-is-down',
      'messages-are-stuck',
      'message-reached-dead-letter-topic',
      'email-failed-for-good',
      'push-failed-for-good',
      'jobs-are-waiting',
      'mail-server-cannot-be-reached',
      'app-cannot-be-reached-from-outside',
      'budget-is-nearly-spent',
    ]);
    expect(new Set(alerts.map((one) => one.title)).size).toBe(alerts.length);
  });

  it("and one that only Grafana Cloud gets, because it reads Grafana Cloud's own numbers, with names no other alert has", () => {
    expect(cloudAlerts.map((one) => one.uid)).toEqual(['free-limit-is-near']);
    expect(new Set(every.map((one) => one.uid)).size).toBe(every.length);
    expect(new Set(every.map((one) => one.title)).size).toBe(every.length);
  });

  it.each(every)(
    '$uid answers with a number above 0 while it fires, as its threshold needs',
    (one) => {
      const answersAboveZero = /> \d+(\.\d+)?\)?$/.test(one.expr);
      const answersOne = one.expr.startsWith('absent_over_time(');
      expect(answersAboveZero || answersOne, one.expr).toBe(true);
      expect(one.expr).not.toMatch(/ < \d/);
    }
  );

  it.each(every)('$uid has a runbook that exists', (one) => {
    expect(one.runbook).toBe(`${one.uid}.md`);
    expect(existsSync(`${runbookFolder}${one.runbook}`)).toBe(true);
  });

  it.each(every)('$uid opens a panel that exists on its dashboard', (one) => {
    const panelsOf = { app: appPanels, platform: platformPanels, usage: usagePanels } as const;
    expect(Object.keys(panelsOf)).toContain(one.dashboard);
    const known: readonly number[] = Object.values(
      panelsOf[one.dashboard as keyof typeof panelsOf]
    );
    expect(known).toContain(one.panel);
  });

  it.each(every)('$uid says in a sentence what is wrong, and whether it wakes the owner', (one) => {
    expect(one.summary.length).toBeGreaterThan(30);
    expect(one.summary.endsWith('.')).toBe(false);
    expect(typeof one.wakes).toBe('boolean');
  });
});

describe('the alerts that wake the owner', () => {
  it('are the six the owner chose on 2026-12-10, and no other', () => {
    expect(
      every
        .filter((one) => one.wakes)
        .map((one) => one.uid)
        .sort()
    ).toEqual([
      'app-answers-with-errors',
      'app-cannot-be-reached-from-outside',
      'backup-is-too-old',
      'host-is-filling-up',
      'kafka-broker-is-down',
      'telemetry-went-silent',
    ]);
  });

  it('carry the severity that infra/grafana sends as an important push, and the others the one it sends as a quiet push', () => {
    const levels = readFileSync(routing, 'utf8');
    expect(levels).toMatch(
      new RegExp(
        `wake\\s*=\\s*\\{[^}]*severity\\s*=\\s*"${severities.wakes}"[^}]*important\\s*=\\s*true`
      )
    );
    expect(levels).toMatch(
      new RegExp(
        `quiet\\s*=\\s*\\{[^}]*severity\\s*=\\s*"${severities.quiet}"[^}]*important\\s*=\\s*false`
      )
    );
  });
});

describe('an app that answers with errors', () => {
  const one = alert('app-answers-with-errors');

  it('means more than 5% of its requests failed at the server, for 5 minutes', () => {
    expect(one.expr).toContain('http_response_status_code=~"5.."');
    expect(one.expr.endsWith('> 0.05')).toBe(true);
    expect(one.for).toBe('5m');
  });

  it('is one rule for every app, and names the app that fails', () => {
    expect(one.expr).toContain('sum by (service_name)');
    expect(one.summary).toContain('{{ $labels.service_name }}');
  });

  it('leaves the ingress out, which would repeat the failure of the app behind it', () => {
    expect(one.expr.match(/service_name!="traefik"/g)).toHaveLength(2);
  });
});

describe('an app that is slow', () => {
  const one = alert('app-is-slow');

  it('means its slowest 5% of requests took longer than the limit, for 10 minutes', () => {
    expect(slowestAllowed).toBe(1);
    expect(one.expr).toBe(
      'histogram_quantile(0.95, sum by (service_name, le) (rate(http_server_request_duration_seconds_bucket{service_name!="traefik"}[5m]) unless on (service_name, http_route) (http_server_request_duration_seconds_bucket{service_name="cv-api", http_route="/api/v1/questions"}))) > 1'
    );
    expect(one.for).toBe('10m');
  });

  it("leaves out the routes that wait on purpose for an outside service, such as Ask's questions to Claude", () => {
    expect(slowByDesign).toEqual([{ app: 'cv-api', route: '/api/v1/questions' }]);
    for (const slow of slowByDesign) {
      expect(one.expr).toContain(`service_name="${slow.app}", http_route="${slow.route}"`);
    }
  });

  it('still covers every other route of every app, and every route of the app that has one left out', () => {
    expect(one.expr).toContain(
      'rate(http_server_request_duration_seconds_bucket{service_name!="traefik"}[5m])'
    );
    expect(one.expr).toContain('unless on (service_name, http_route)');
  });
});

describe('a budget that is nearly spent', () => {
  const one = alert('budget-is-nearly-spent');

  it('means an app has spent more than 80% of a monthly budget, as its own gauge says', () => {
    expect(budgetShareAllowed).toBe(0.8);
    expect(one.expr).toBe('max by (service_name, budget) ({__name__=~".+_budget_spent"}) > 0.8');
    expect(one.summary).toContain('more than 80%');
  });

  it('is one rule for every app whose gauge ends in _budget_spent, and names the app and the budget', () => {
    expect(one.summary).toContain('{{ $labels.service_name }}');
    expect(one.summary).toContain('{{ $labels.budget }}');
  });

  it('fires at once, and does not wake the owner', () => {
    expect(one.for).toBe('0s');
    expect(one.wakes).toBe(false);
  });

  it("opens the panel of the app's budgets on the App dashboard", () => {
    expect(one.dashboard).toBe('app');
    expect(one.panel).toBe(appPanels.budgets);
  });
});

describe('a host that is filling up', () => {
  const one = alert('host-is-filling-up');

  it('means its memory is above 85%, or one disk above 80%', () => {
    expect(one.expr).toContain(
      '(1 - sum(node_memory_MemAvailable_bytes) / sum(node_memory_MemTotal_bytes)) > 0.85'
    );
    expect(one.expr).toContain(' or ');
    expect(one.expr.endsWith('> 0.8')).toBe(true);
  });
});

describe('a backup that is too old', () => {
  const one = alert('backup-is-too-old');

  it("means a product's newest dump has been older than 2 hours for 5 minutes, as toolkit's record 0023 says", () => {
    expect(oldestDumpAllowed).toBe(7200);
    expect(one.expr).toBe(
      '(time() - max by (compose_project) (platform_backup_last_success_timestamp_seconds)) > 7200'
    );
    expect(one.for).toBe('5m');
  });

  it('names the product, and stays quiet through one dump that failed and the next that passed', () => {
    expect(one.summary).toContain('{{ $labels.compose_project }}');
    expect(one.for).not.toBe('0s');
  });
});

describe('a restore test that is too old', () => {
  const one = alert('restore-test-is-too-old');

  it("means a product's last good restore test is older than 35 days, as toolkit's record 0023 says", () => {
    expect(oldestRestoreTestAllowed).toBe(3024000);
    expect(one.expr).toBe(
      '(time() - max by (compose_project) (platform_restore_test_last_success_timestamp_seconds)) > 3024000'
    );
  });

  it('fires at once, also for a product whose dumps never restored, which the host reports as 0', () => {
    expect(one.for).toBe('0s');
    expect(one.summary).toContain('{{ $labels.compose_project }}');
  });
});

describe('telemetry that went silent', () => {
  const one = alert('telemetry-went-silent');

  it('means the agent sent no heartbeat for 10 minutes, and fires at once', () => {
    expect(one.expr).toBe('absent_over_time(alloy_build_info[10m])');
    expect(one.for).toBe('0s');
  });
});

describe('container logs that stopped', () => {
  const one = alert('container-logs-stopped');
  const compose = readFileSync(new URL('../../stack/compose.yaml', import.meta.url), 'utf8');

  it('means no line of the heartbeat service reached the logs for 10 minutes, and fires at once', () => {
    expect(one.datasource).toBe(lokiUid);
    expect(one.expr).toBe('absent_over_time({service_name="logs-heartbeat"}[10m])');
    expect(one.for).toBe('0s');
  });

  it('reads the service that the shared services run on the laptop and on the host', () => {
    expect(compose).toContain('\n  logs-heartbeat:\n');
  });

  it('arrives as a quiet push, because the outside check wakes the owner when visitors are affected', () => {
    expect(one.wakes).toBe(false);
    expect(alert('app-cannot-be-reached-from-outside').wakes).toBe(true);
  });

  it('opens the panel that shows the log lines of every service', () => {
    expect(one.dashboard).toBe('platform');
    expect(one.panel).toBe(platformPanels.linesByService);
  });
});

describe('a Kafka broker that is down', () => {
  const one = alert('kafka-broker-is-down');

  it("means the agent's check of the broker's port has failed for 5 minutes, answered as 1", () => {
    expect(one.expr).toBe('(1 - max(probe_success{job="kafka"})) > 0');
    expect(one.for).toBe('5m');
  });

  it('reads a check that needs no sign-in, so the broker needs no user for the agent', () => {
    expect(one.expr).not.toContain('kafka_');
  });
});

describe('messages that are stuck', () => {
  const one = alert('messages-are-stuck');

  it("means a consumer group has had messages waiting and has handled none for 10 minutes, then 5 more, by the app's own numbers", () => {
    expect(one.expr).toContain(
      'max by (service_name, messaging_destination_name, messaging_consumer_group_name) (zigordev_events_consumer_lag) > 0'
    );
    expect(one.expr).toContain(
      'unless on (service_name, messaging_destination_name, messaging_consumer_group_name)'
    );
    expect(one.expr).toContain('increase(messaging_client_consumed_messages_total[10m])');
    expect(one.for).toBe('5m');
  });

  it('names the app and the topic', () => {
    expect(one.summary).toContain('{{ $labels.service_name }}');
    expect(one.summary).toContain('{{ $labels.messaging_destination_name }}');
  });
});

describe('a message that reached a dead-letter topic', () => {
  const one = alert('message-reached-dead-letter-topic');

  it('fires at once for every message an app set aside, with the reason', () => {
    expect(one.expr).toBe(
      'sum by (service_name, messaging_destination_name, zigordev_events_reason) (increase(zigordev_events_dead_letters_total[10m])) > 0'
    );
    expect(one.for).toBe('0s');
    expect(one.summary).toContain('{{ $labels.zigordev_events_reason }}');
  });
});

describe('an email that failed for good', () => {
  const one = alert('email-failed-for-good');

  it('fires at once for every email that the notifications service ended as failed, by its own count', () => {
    expect(one.expr).toBe(
      'sum by (service_name, producer) (increase(notifications_email_deliveries_total{outcome="failed"}[10m])) > 0'
    );
    expect(one.for).toBe('0s');
    expect(one.wakes).toBe(false);
  });

  it('names the app that asked for the email', () => {
    expect(one.summary).toContain('{{ $labels.producer }}');
  });
});

describe('a push that failed for good', () => {
  const one = alert('push-failed-for-good');

  it('fires at once for every push that the notifications service ended as failed, but for a phone that went away', () => {
    expect(one.expr).toBe(
      'sum by (service_name, producer, outcome) (increase(notifications_push_deliveries_total{outcome!~"sent|unregistered|invalid_token"}[10m])) > 0'
    );
    expect(one.for).toBe('0s');
    expect(one.wakes).toBe(false);
  });

  it('names the app that asked for the push, and why it failed', () => {
    expect(one.summary).toContain('{{ $labels.producer }}');
    expect(one.summary).toContain('{{ $labels.outcome }}');
  });
});

describe('jobs that are waiting', () => {
  const one = alert('jobs-are-waiting');

  it("means a queue has had jobs ready to start for 15 minutes, by pg-boss's own count, in every app", () => {
    expect(one.expr).toBe(
      'max by (service_name, messaging_destination_name) (pgboss_queue_jobs{pgboss_job_state="ready"}) > 0'
    );
    expect(one.for).toBe('15m');
    expect(one.wakes).toBe(false);
  });

  it('names the app and the queue', () => {
    expect(one.summary).toContain('{{ $labels.service_name }}');
    expect(one.summary).toContain('{{ $labels.messaging_destination_name }}');
  });
});

describe('a mail server that cannot be reached', () => {
  const one = alert('mail-server-cannot-be-reached');

  it("means the notifications service's own check of its mail server has failed for 10 minutes", () => {
    expect(one.expr).toBe('(1 - max by (service_name) (notifications_provider_up)) > 0');
    expect(one.for).toBe('10m');
    expect(one.wakes).toBe(false);
  });
});

describe('an app that cannot be reached from outside', () => {
  const one = alert('app-cannot-be-reached-from-outside');

  it('means the latest outside check of a product failed from every place, for 5 minutes', () => {
    expect(one.expr).toBe('(1 - max by (product) (probe_success{product!=""})) > 0');
    expect(one.for).toBe('5m');
    expect(one.wakes).toBe(true);
    expect(one.summary).toContain('{{ $labels.product }}');
  });

  it('reads only the outside checks, whose label product infra/grafana sets, and not the check of the broker', () => {
    expect(readFileSync(outsideChecks, 'utf8')).toMatch(/labels = \{\s*product = each\.key\s*\}/);
    expect(one.expr).not.toContain('job="kafka"');
  });
});

describe('a free limit that is near', () => {
  const one = alert('free-limit-is-near');

  it("reads Grafana Cloud's usage numbers, which only Grafana Cloud has, and its dashboard is only there too", () => {
    expect(one.datasource).toBe('grafanacloud-usage');
    expect(one.dashboard).toBe('usage');
    expect(alerts.some((other) => other.datasource === one.datasource)).toBe(false);
  });

  it('means more than 80% of any free limit is in use, as the plan says, and names the limit', () => {
    expect(freeLimitShareAllowed).toBe(0.8);
    expect(one.expr.endsWith(') > 0.8')).toBe(true);
    expect(one.summary).toContain('{{ $labels.limit }}');
    for (const limit of freeLimits) {
      expect(one.expr).toContain(
        `label_replace(max(${limit.used}) / max(${limit.included}), "limit", "${limit.name}", "", "")`
      );
    }
  });

  it('fires at once, and does not wake the owner', () => {
    expect(one.for).toBe('0s');
    expect(one.wakes).toBe(false);
  });
});
