import type * as dashboard from '@grafana/grafana-foundation-sdk/dashboard';
import { oldestRestoreTestAllowed } from './alerts.ts';
import { build, lastRestoreTestAge, newestDumpAge, type Row } from './dashboards.ts';
import { goal, notes, type Panel } from './panels.ts';
import { docs } from './resources.ts';

export const measurePanels = {
  mergeToProduction: 1,
  fullCheck: 2,
  stepsByHand: 3,
  failedRequestsInRollback: 4,
  newProduct: 5,
  dataLost: 6,
  hostRebuild: 7,
  restoreTest: 8,
  rulesWithoutCheck: 9,
  monthlyBill: 10,
  howEachIsMeasured: 11,
} as const;

export interface Live {
  readonly kind: 'live';
  readonly expr: string;
  readonly how: string;
}

export interface Measured {
  readonly kind: 'measured';
  readonly value: number;
  readonly on: string;
  readonly how: string;
}

export interface Later {
  readonly kind: 'later';
  readonly when: string;
  readonly how: string;
}

export interface Target {
  readonly panel: number;
  readonly title: string;
  readonly goal: string;
  readonly unit: string;
  readonly decimals?: number;
  readonly redFrom: number;
  readonly reading: Live | Measured | Later;
}

export const monthlyBudgetUsd = 45;
export const worstDumpAgeAllowed = 65 * 60;
export const worstCaseWindow = '7d';

export const targets: readonly Target[] = [
  {
    panel: measurePanels.mergeToProduction,
    title: 'Merge to production',
    goal: 'A merge reaches production in under 10 minutes.',
    unit: 's',
    redFrom: 10 * 60,
    reading: {
      kind: 'measured',
      value: 562,
      on: '2026-12-15',
      how: 'The median time from a merge to the end of its deploy, over the last 20 deploys of playground, from 2026-12-09 to 2026-12-14. 13 of the 20 took under 10 minutes. The notifications service took 4.4 minutes, and 17 of its 20 took under 10.',
    },
  },
  {
    panel: measurePanels.fullCheck,
    title: 'Laptop check',
    goal: 'The full check on the laptop takes under 10 minutes.',
    unit: 's',
    redFrom: 10 * 60,
    reading: {
      kind: 'measured',
      value: 93,
      on: '2026-12-10',
      how: 'pnpm check printed 93 s in platform, the slowest of the four repos on the laptop. toolkit took 68 s, playground 46 s and notifications 32 s.',
    },
  },
  {
    panel: measurePanels.stepsByHand,
    title: 'Deploy steps by hand',
    goal: 'A deploy needs no step by hand.',
    unit: 'none',
    redFrom: 1,
    reading: {
      kind: 'measured',
      value: 0,
      on: '2026-12-10',
      how: 'The environment production of platform, playground and notifications asks only that the run comes from main, so every merge deploys by itself.',
    },
  },
  {
    panel: measurePanels.failedRequestsInRollback,
    title: 'Rollback: failed requests',
    goal: 'A failed deploy rolls back by itself, with no failed request.',
    unit: 'none',
    redFrom: 1,
    reading: {
      kind: 'measured',
      value: 0,
      on: '2026-12-11',
      how: 'The rollback drill of step 7.1, on the notifications service in production: none of the 1,097 answers taken through the drill failed, and the host put the version before back 51 s after the workflow asked. [The rollback runbook](https://github.com/zigordev/platform/blob/main/docs/runbooks/rollback.md) says how to take it again.',
    },
  },
  {
    panel: measurePanels.newProduct,
    title: 'Template to new product',
    goal: 'A new product runs on the laptop within 1 hour of starting from the template, with no change to toolkit or platform.',
    unit: 's',
    redFrom: 60 * 60,
    reading: {
      kind: 'later',
      when: 'when CV is made',
      how: 'It is measured when CV, the first product after the platform is finished, is made from the template with the skill new-product.',
    },
  },
  {
    panel: measurePanels.dataLost,
    title: 'Worst data loss, 7 days',
    goal: 'At most 1 hour of data is lost in the worst case.',
    unit: 's',
    redFrom: worstDumpAgeAllowed,
    reading: {
      kind: 'live',
      expr: `max(max_over_time((${newestDumpAge})[${worstCaseWindow}:1m]))`,
      how: 'The oldest that the newest dump of any product grew in the last 7 days. A dump runs every hour at minute 17, its timer may start it a minute late, and the agent reads its time once a minute, so the panel turns red past 65 minutes. The alert "A backup is too old" fires past 2 hours.',
    },
  },
  {
    panel: measurePanels.hostRebuild,
    title: 'Host rebuild',
    goal: 'The host is rebuilt from nothing, with every app running, within 1 hour.',
    unit: 's',
    redFrom: 60 * 60,
    reading: {
      kind: 'measured',
      value: 445,
      on: '2026-12-09',
      how: 'The rebuild of [platform#132](https://github.com/zigordev/platform/pull/132), watched from outside every 10 seconds. The products stopped answering at 17:35:54 UTC, the new host started at 17:36:40, and every product answered again at 17:43:19.',
    },
  },
  {
    panel: measurePanels.restoreTest,
    title: 'Restore test age',
    goal: 'The newest backup is restored and checked every month.',
    unit: 's',
    redFrom: oldestRestoreTestAllowed,
    reading: {
      kind: 'live',
      expr: `max(${lastRestoreTestAge})`,
      how: 'The oldest of the products\' last good restore tests. The test runs on the 1st of each month at 04:00 UTC, and an hour after each boot. The panel turns red past 35 days, when the alert "A restore test is too old" fires.',
    },
  },
  {
    panel: measurePanels.rulesWithoutCheck,
    title: 'Rules without a check',
    goal: 'Every rule names the check that enforces it.',
    unit: 'none',
    redFrom: 1,
    reading: {
      kind: 'measured',
      value: 3,
      on: '2026-12-10',
      how: 'Three of the changes that wait for the owner have no row in the table "What enforces each rule" of the core rules, and neither the permission rules nor the guard hook stops them: a tool the handbook does not list yet, a new major version of a dependency, and a message on a pull request or an issue that the task is not about.',
    },
  },
  {
    panel: measurePanels.monthlyBill,
    title: "Last month's AWS bill",
    goal: 'The monthly bill stays within the budget for the size of the platform.',
    unit: 'currencyUSD',
    decimals: 2,
    redFrom: monthlyBudgetUsd,
    reading: {
      kind: 'measured',
      value: 27.6,
      on: '2026-12-10',
      how: "AWS's bill for November 2026, the month the host started. A whole month at today's size comes to about $38. The budget alarm fires at $45.",
    },
  },
];

function state(target: Target): string {
  switch (target.reading.kind) {
    case 'live':
      return 'Live.';
    case 'measured':
      return `Measured on ${target.reading.on}.`;
    case 'later':
      return 'Not measured yet.';
  }
}

function panel(target: Target): Panel {
  const { reading } = target;
  const query =
    reading.kind === 'live'
      ? { expr: reading.expr, legend: 'Live' }
      : reading.kind === 'measured'
        ? { expr: `vector(${reading.value})`, legend: `Measured ${reading.on}` }
        : undefined;
  return goal({
    id: target.panel,
    title: target.title,
    description: `${target.goal} ${state(target)} ${reading.how}`,
    unit: target.unit,
    ...(target.decimals === undefined ? {} : { decimals: target.decimals }),
    redFrom: target.redFrom,
    ...(query === undefined ? {} : { query }),
    noValue: reading.kind === 'later' ? `Measured ${reading.when}` : 'No data',
  });
}

export function howEachIsMeasured(): string {
  return [
    `Each panel above is one target of the plan. Green means it holds, and red means it does not. A live panel reads the numbers the platform sends. Any other panel shows the last measurement, and [Measure the ten targets](${docs}/measures.md) says how to take it again.`,
    '',
    ...targets.map(
      (target, index) => `${index + 1}. **${target.goal}** ${state(target)} ${target.reading.how}`
    ),
  ].join('\n');
}

export function measuresRows(): Row[] {
  return [
    { title: 'The ten targets', panels: targets.map(panel) },
    {
      title: 'How each is measured',
      panels: [notes(measurePanels.howEachIsMeasured, 'How each is measured', howEachIsMeasured())],
    },
  ];
}

export function measuresDashboard(): dashboard.Dashboard {
  return build('measures', 'Measures', measuresRows()).build();
}
