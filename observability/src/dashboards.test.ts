import type * as dashboard from '@grafana/grafana-foundation-sdk/dashboard';
import { describe, expect, it } from 'vitest';
import { browserPanels, browsersDashboard, vitals } from './browsers.ts';
import {
  appDashboard,
  appPanels,
  freeLimits,
  platformDashboard,
  platformPanels,
  usageDashboard,
  usagePanels,
} from './dashboards.ts';
import { measurePanels, measuresDashboard } from './measures.ts';

interface Target {
  readonly expr?: string;
}

function panels(model: dashboard.Dashboard): dashboard.Panel[] {
  return (model.panels ?? []).filter((panel): panel is dashboard.Panel => panel.type !== 'row');
}

function rows(model: dashboard.Dashboard): string[] {
  return (model.panels ?? [])
    .filter((panel) => panel.type === 'row')
    .map((panel) => panel.title ?? '');
}

function queries(model: dashboard.Dashboard): string[] {
  return panels(model).flatMap((panel) =>
    (panel.targets ?? []).map((target) => (target as Target).expr ?? '')
  );
}

function question(model: dashboard.Dashboard, id: number): string {
  const target = panels(model).find((panel) => panel.id === id)?.targets?.[0] as Target | undefined;
  return target?.expr ?? '';
}

function grouped(query: string): string[] {
  return [...query.matchAll(/\bby \(([^)]*)\)/g)].flatMap((match) =>
    (match[1] ?? '').split(',').map((label) => label.trim())
  );
}

const app = appDashboard();
const platform = platformDashboard();
const usage = usageDashboard();
const measures = measuresDashboard();
const browsers = browsersDashboard();

describe.each([
  ['app', app, appPanels],
  ['platform', platform, platformPanels],
  ['usage', usage, usagePanels],
  ['measures', measures, measurePanels],
  ['browsers', browsers, browserPanels],
] as const)('the %s dashboard', (uid, model, ids) => {
  it('has a fixed name in Grafana, so a link to it never breaks', () => {
    expect(model.uid).toBe(uid);
  });

  it('cannot be edited in Grafana, because the code is its source', () => {
    expect(model.editable).toBe(false);
    expect(model.tags).toEqual(['zigordev']);
    expect(model.refresh).toBe('30s');
  });

  it('gives every panel the number that the code names it by, so an alert can point at it', () => {
    const numbers = panels(model).map((panel) => panel.id);
    expect(numbers).toEqual(Object.values(ids));
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it('never asks an empty question', () => {
    for (const query of queries(model)) {
      expect(query).not.toBe('');
    }
  });

  it('groups only by labels that hold a few known values, never an id, an address or a raw path', () => {
    const allowed = [
      'le',
      'service_name',
      'service_version',
      'http_route',
      'http_response_status_code',
      'level',
      'event',
      'device',
      'service',
      'compose_project',
      'messaging_destination_name',
      'messaging_consumer_group_name',
      'zigordev_events_reason',
      'producer',
      'outcome',
      'product',
      'probe',
      'budget',
      'app_name',
      'browser_name',
      'event_name',
      'type',
    ];
    for (const query of queries(model)) {
      for (const label of grouped(query)) {
        expect(allowed, query).toContain(label);
      }
    }
  });
});

describe.each([
  ['app', app],
  ['platform', platform],
  ['usage', usage],
  ['browsers', browsers],
] as const)('the %s dashboard, which is made only of questions,', (_uid, model) => {
  it('asks a question in every panel', () => {
    for (const panel of panels(model)) {
      expect(panel.targets?.length ?? 0, panel.title).toBeGreaterThan(0);
    }
  });
});

describe('the app dashboard', () => {
  it('lets the reader pick the app, from the apps that report requests', () => {
    expect(app.templating?.list).toHaveLength(1);
    expect(app.templating?.list?.[0]).toEqual(
      expect.objectContaining({
        name: 'app',
        label: 'App',
        type: 'query',
        query: 'label_values(http_server_request_duration_seconds_count, service_name)',
      })
    );
  });

  it('asks every question about the picked app, and about no other', () => {
    for (const query of queries(app)) {
      expect(query).toContain('service_name="$app"');
    }
  });

  it('shows what the plan asks for: whether it is up, its version, requests, failures, response times, events, errors, messages, jobs and budgets', () => {
    expect(rows(app)).toEqual([
      'Now',
      'Requests',
      'Response times',
      'Logs and events',
      'Messages',
      'Jobs',
      'Budgets',
    ]);
    expect(panels(app).map((panel) => panel.title)).toEqual([
      'Copies reporting',
      'Version',
      'Requests per second',
      'Share of requests that fail',
      'Response time of the slowest 5%',
      'Requests by route',
      'Responses by status',
      'Response time',
      'Response time of the slowest 5%, by route',
      'Log lines by level',
      'Events',
      'Errors and warnings',
      'Messages waiting, by topic',
      'Messages set aside, by topic',
      'Jobs ready to start, by queue',
      'Share of each monthly budget spent',
    ]);
  });

  it("shows the share of each monthly budget the app has spent, from any gauge of the app's whose name ends in _budget_spent", () => {
    expect(question(app, appPanels.budgets)).toBe(
      'max by (budget) ({__name__=~".+_budget_spent", service_name="$app"})'
    );
  });

  it('leaves the routes that wait on purpose out of the response time of the slowest 5%, as the alert does, and says so', () => {
    expect(question(app, appPanels.slowest)).toBe(
      'histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{service_name="$app"}[5m]) unless on (service_name, http_route) (http_server_request_duration_seconds_bucket{service_name="cv-api", http_route="/api/v1/questions"})))'
    );
    const slowest = panels(app).find((panel) => panel.id === appPanels.slowest);
    expect(slowest?.description).toContain('Claude');
    expect(question(app, appPanels.times)).not.toContain('unless');
  });

  it("shows the app's jobs that are ready to start, from pg-boss's own count", () => {
    expect(question(app, appPanels.jobsReady)).toBe(
      'max by (messaging_destination_name) (pgboss_queue_jobs{service_name="$app", pgboss_job_state="ready"})'
    );
  });

  it("shows the app's waiting and set-aside messages from the numbers @zigordev/events reports", () => {
    expect(question(app, appPanels.waiting)).toBe(
      'max by (messaging_destination_name, messaging_consumer_group_name) (zigordev_events_consumer_lag{service_name="$app"})'
    );
    expect(question(app, appPanels.setAside)).toBe(
      'sum by (messaging_destination_name, zigordev_events_reason) (increase(zigordev_events_dead_letters_total{service_name="$app"}[$__rate_interval]))'
    );
  });

  it('counts a request as failed when the server is at fault, not the visitor', () => {
    expect(question(app, appPanels.failing)).toContain('http_response_status_code=~"5.."');
  });

  it('reads the level and the event from the log line itself', () => {
    expect(question(app, appPanels.problems)).toBe(
      '{service_name="$app"} | json | level=~"error|warn"'
    );
  });
});

describe('the platform dashboard', () => {
  it('has no list to pick from, because there is one platform', () => {
    expect(platform.templating?.list ?? []).toEqual([]);
  });

  it('shows the machine, the ingress, the telemetry itself, the backups, the broker, the email service and the checks from outside', () => {
    expect(rows(platform)).toEqual([
      'The machine',
      'The ingress',
      'Telemetry',
      'Backups',
      'Kafka',
      'Email',
      'Push',
      'From outside',
    ]);
  });

  it('shows the emails that ended and whether the mail server answers, from the numbers of the notifications service', () => {
    expect(question(platform, platformPanels.emailsEnded)).toBe(
      'sum by (producer, outcome) (increase(notifications_email_deliveries_total[$__rate_interval]))'
    );
    expect(question(platform, platformPanels.mailServerAnswers)).toBe(
      'max by (service_name) (notifications_provider_up)'
    );
  });

  it('shows the pushes that ended, by app and outcome, from the numbers of the notifications service', () => {
    expect(question(platform, platformPanels.pushesEnded)).toBe(
      'sum by (producer, outcome) (increase(notifications_push_deliveries_total[$__rate_interval]))'
    );
  });

  it("shows each outside check of each live product, by place, and leaves out the agent's check of the broker", () => {
    expect(question(platform, platformPanels.outsideChecks)).toBe(
      'max by (product, probe) (probe_success{product!=""})'
    );
  });

  it("shows whether the broker answers, from the agent's check of its port", () => {
    expect(question(platform, platformPanels.brokerAnswers)).toBe(
      'max(probe_success{job="kafka"})'
    );
  });

  it("shows how old each product's newest dump and last good restore test are", () => {
    expect(question(platform, platformPanels.dumpAge)).toBe(
      'time() - max by (compose_project) (platform_backup_last_success_timestamp_seconds)'
    );
    expect(question(platform, platformPanels.restoreTestAge)).toBe(
      'time() - max by (compose_project) (platform_restore_test_last_success_timestamp_seconds)'
    );
  });

  it('counts a disk once, however many folders it is mounted at', () => {
    expect(question(platform, platformPanels.diskOverTime)).toBe(
      '1 - max by (device) (node_filesystem_avail_bytes) / max by (device) (node_filesystem_size_bytes)'
    );
  });
});

describe('the usage dashboard', () => {
  it("is named Free limits, and every panel reads Grafana Cloud's usage numbers, so only Grafana Cloud gets it", () => {
    expect(usage.title).toBe('Free limits');
    for (const panel of panels(usage)) {
      expect(panel.datasource).toEqual({ type: 'prometheus', uid: 'grafanacloud-usage' });
    }
  });

  it('shows the share in use of each free limit now, and all of them over time', () => {
    expect(rows(usage)).toEqual(['Share in use', 'Over time']);
    expect(freeLimits.map((limit) => limit.panel)).toEqual([
      usagePanels.metricsSeries,
      usagePanels.logs,
      usagePanels.traces,
      usagePanels.profiles,
      usagePanels.outsideChecks,
      usagePanels.users,
    ]);
    for (const limit of freeLimits) {
      expect(question(usage, limit.panel)).toBe(`max(${limit.used}) / max(${limit.included})`);
    }
    const overTime = panels(usage).find((panel) => panel.id === usagePanels.overTime);
    expect(overTime?.targets).toHaveLength(freeLimits.length);
  });

  it('divides the use by the amount Grafana Cloud says is included, so a change of plan needs no change here', () => {
    for (const limit of freeLimits) {
      expect(limit.used).toMatch(/^grafanacloud_org_/);
      expect(limit.included).toMatch(/^grafanacloud_org_\w*included\w*$/);
    }
  });
});

describe('the browsers dashboard', () => {
  const app = 'source="browser", app_name="$app"';

  it('lets the reader pick the app, from the apps whose pages send browser monitoring', () => {
    expect(browsers.title).toBe('Browsers');
    expect(browsers.templating?.list).toHaveLength(1);
    expect(browsers.templating?.list?.[0]).toEqual(
      expect.objectContaining({
        name: 'app',
        label: 'App',
        type: 'query',
        datasource: { type: 'loki', uid: 'loki' },
        query: 'label_values({source="browser"}, app_name)',
      })
    );
  });

  it("reads only the picked app's browser lines, from Loki", () => {
    for (const panel of panels(browsers)) {
      expect(panel.datasource, panel.title).toEqual({ type: 'loki', uid: 'loki' });
    }
    for (const query of queries(browsers)) {
      expect(query).toContain(app);
    }
  });

  it('shows what the owner asked for on 2026-12-26: visits, speed and browser errors', () => {
    expect(rows(browsers)).toEqual(['Now', 'Visits', 'Speed', 'Errors']);
    expect(panels(browsers).map((panel) => panel.title)).toEqual([
      'Visits',
      'Pages opened',
      'Browser errors',
      'Visits by browser',
      'Visits and pages opened',
      "The app's own actions",
      'Main content shown (LCP)',
      'Answer to a tap (INP)',
      'Page moving about (CLS)',
      "Server's first byte (TTFB)",
      'Speed over time, for three page loads in four',
      'Browser errors, by type',
      'The latest browser errors',
    ]);
    for (const panel of panels(browsers).filter((one) => one.type === 'stat')) {
      expect(panel.description, panel.title).not.toBe('');
    }
  });

  it('counts a visit when it starts, and a page each time one opens, in full or through a link inside the site', () => {
    expect(question(browsers, browserPanels.visits)).toBe(
      `sum(count_over_time({${app}, kind="event"} | logfmt | event_name="session_start" [$__range])) or vector(0)`
    );
    expect(question(browsers, browserPanels.pages)).toBe(
      `sum(count_over_time({${app}, kind="event"} | logfmt | event_name=~"faro[.](performance[.])?navigation" [$__range])) or vector(0)`
    );
  });

  it("measures speed as Google does, by the value three page loads in four stay under, coloured by Google's limits", () => {
    expect(vitals.map((vital) => [vital.measure, vital.good, vital.poor])).toEqual([
      ['lcp', 2500, 4000],
      ['inp', 200, 500],
      ['cls', 0.1, 0.25],
      ['ttfb', 800, 1800],
    ]);
    for (const vital of vitals) {
      const panel = panels(browsers).find((one) => one.id === vital.panel);
      expect(question(browsers, vital.panel)).toBe(
        `quantile_over_time(0.75, {${app}, kind="measurement"} |= "${vital.measure}=" | logfmt | ${vital.measure}!="" | unwrap ${vital.measure} | __error__="" [$__range]) by (app_name)`
      );
      expect(panel?.fieldConfig?.defaults?.thresholds?.steps?.map((step) => step.value)).toEqual([
        null,
        vital.good,
        vital.poor,
      ]);
    }
  });

  it("shows the app's own actions, and leaves out Faro's own events", () => {
    expect(question(browsers, browserPanels.actions)).toBe(
      `sum by (event_name) (count_over_time({${app}, kind="event"} | logfmt | event_name!~"faro[.].+|session_.+" [$__auto]))`
    );
  });

  it('shows the browser errors by type, and the latest of them in full', () => {
    expect(question(browsers, browserPanels.errorsByType)).toBe(
      `sum by (type) (count_over_time({${app}, kind="exception"} | logfmt [$__auto]))`
    );
    expect(question(browsers, browserPanels.latestErrors)).toBe(`{${app}, kind="exception"}`);
  });

  it('opens on the last 7 days, because visits are few and Grafana keeps the lines 14 days', () => {
    expect(browsers.time).toEqual({ from: 'now-7d', to: 'now' });
  });
});

describe.each([
  ['app', app],
  ['platform', platform],
  ['browsers', browsers],
] as const)('the charts of the %s dashboard', (_uid, model) => {
  it('show their legend under the chart, so a reader on a phone can tell the lines apart without a pointer', () => {
    const charts = panels(model).filter((panel) => panel.type === 'timeseries');
    expect(charts.length).toBeGreaterThan(0);
    for (const chart of charts) {
      expect(chart.options?.legend, chart.title).toEqual(
        expect.objectContaining({ showLegend: true, displayMode: 'list', placement: 'bottom' })
      );
    }
  });
});

describe('the counts of the browsers dashboard', () => {
  it('show visits and pages in a plain colour, because no number of visits is good or bad', () => {
    for (const id of [browserPanels.visits, browserPanels.pages, browserPanels.browsers]) {
      const panel = panels(browsers).find((one) => one.id === id);
      expect(panel?.options?.colorMode, panel?.title).toBe('none');
    }
  });

  it('turn browser errors orange from the first one', () => {
    const panel = panels(browsers).find((one) => one.id === browserPanels.errors);
    expect(panel?.fieldConfig?.defaults?.thresholds?.steps).toEqual([
      { value: null, color: 'green' },
      { value: 1, color: 'orange' },
    ]);
  });

  it('show one number for each browser, named after it', () => {
    const panel = panels(browsers).find((one) => one.id === browserPanels.browsers);
    expect(panel?.options?.reduceOptions).toEqual(expect.objectContaining({ values: true }));
    expect(panel?.targets?.[0]).toEqual(
      expect.objectContaining({ legendFormat: '{{browser_name}}' })
    );
  });
});
