import * as common from '@grafana/grafana-foundation-sdk/common';
import * as dashboard from '@grafana/grafana-foundation-sdk/dashboard';
import * as loki from '@grafana/grafana-foundation-sdk/loki';
import * as stat from '@grafana/grafana-foundation-sdk/stat';
import { build, type Row } from './dashboards.ts';
import { lines, linesOverTime, logLines, type Panel } from './panels.ts';
import { lokiUid } from './resources.ts';

export const browserPanels = {
  visits: 1,
  pages: 2,
  errors: 3,
  browsers: 4,
  visitsOverTime: 5,
  actions: 6,
  mainContent: 7,
  answer: 8,
  jumps: 9,
  firstByte: 10,
  speedOverTime: 11,
  errorsByType: 12,
  latestErrors: 13,
} as const;

const one = 'source="browser", app_name="$app"';
export const events = `{${one}, kind="event"}`;
export const measurements = `{${one}, kind="measurement"}`;
export const exceptions = `{${one}, kind="exception"}`;

export const visitStarted = '"session_start"';
export const pageOpened = '~"faro[.](performance[.])?navigation"';

export function eventsCounted(event: string, range: string): string {
  return `sum(count_over_time(${events} | logfmt | event_name=${event} [${range}]))`;
}

export function percentile75(measure: string, range: string): string {
  return `quantile_over_time(0.75, ${measurements} |= "${measure}=" | logfmt | ${measure}!="" | unwrap ${measure} | __error__="" [${range}]) by (app_name)`;
}

export interface Vital {
  readonly panel: number;
  readonly measure: string;
  readonly title: string;
  readonly description: string;
  readonly unit: string;
  readonly decimals?: number;
  readonly good: number;
  readonly poor: number;
}

export const vitals: readonly Vital[] = [
  {
    panel: browserPanels.mainContent,
    measure: 'lcp',
    title: 'Main content shown (LCP)',
    description:
      'How long the largest part of the page took to appear, for three page loads in four. Google calls up to 2.5 s good, and more than 4 s poor.',
    unit: 'ms',
    good: 2500,
    poor: 4000,
  },
  {
    panel: browserPanels.answer,
    measure: 'inp',
    title: 'Answer to a tap (INP)',
    description:
      'How long the page took to answer a tap, a click or a key, for three page loads in four. Google calls up to 200 ms good, and more than 500 ms poor.',
    unit: 'ms',
    good: 200,
    poor: 500,
  },
  {
    panel: browserPanels.jumps,
    measure: 'cls',
    title: 'Page moving about (CLS)',
    description:
      'How much the page moved under the reader while it loaded and was read, for three page loads in four. Google calls up to 0.1 good, and more than 0.25 poor.',
    unit: 'none',
    decimals: 2,
    good: 0.1,
    poor: 0.25,
  },
  {
    panel: browserPanels.firstByte,
    measure: 'ttfb',
    title: "Server's first byte (TTFB)",
    description:
      'How long the server took to start sending the page, for three page loads in four. Google calls up to 0.8 s good, and more than 1.8 s poor.',
    unit: 'ms',
    good: 800,
    poor: 1800,
  },
];

function instant(expr: string, legend?: string): loki.DataqueryBuilder {
  const query = new loki.DataqueryBuilder().expr(expr).queryType('instant').refId('A');
  if (legend !== undefined) {
    query.legendFormat(legend);
  }
  return query;
}

function steps(
  ...limits: readonly { readonly value: number | null; readonly color: string }[]
): dashboard.ThresholdsConfigBuilder {
  return new dashboard.ThresholdsConfigBuilder()
    .mode(dashboard.ThresholdsMode.Absolute)
    .steps([...limits]);
}

function count(
  id: number,
  title: string,
  description: string,
  expr: string,
  worthALook?: number
): Panel {
  const panel = new stat.PanelBuilder()
    .id(id)
    .title(title)
    .description(description)
    .datasource(lines)
    .unit('short')
    .graphMode(common.BigValueGraphMode.None)
    .height(4)
    .span(6)
    .withTarget(instant(`${expr} or vector(0)`));
  if (worthALook === undefined) {
    return panel.colorMode(common.BigValueColorMode.None);
  }
  return panel.thresholds(
    steps({ value: null, color: 'green' }, { value: worthALook, color: 'orange' })
  );
}

function countByName(
  id: number,
  title: string,
  description: string,
  expr: string,
  legend: string
): Panel {
  return new stat.PanelBuilder()
    .id(id)
    .title(title)
    .description(description)
    .datasource(lines)
    .unit('short')
    .noValue('No visit yet')
    .textMode(common.BigValueTextMode.ValueAndName)
    .colorMode(common.BigValueColorMode.None)
    .graphMode(common.BigValueGraphMode.None)
    .reduceOptions(new common.ReduceDataOptionsBuilder().values(true).calcs(['lastNotNull']))
    .height(4)
    .span(6)
    .withTarget(instant(expr, legend));
}

function vital(spec: Vital): Panel {
  const panel = new stat.PanelBuilder()
    .id(spec.panel)
    .title(spec.title)
    .description(spec.description)
    .datasource(lines)
    .unit(spec.unit)
    .noValue('No measurement yet')
    .colorMode(common.BigValueColorMode.Background)
    .graphMode(common.BigValueGraphMode.None)
    .thresholds(
      steps(
        { value: null, color: 'green' },
        { value: spec.good, color: 'orange' },
        { value: spec.poor, color: 'red' }
      )
    )
    .height(4)
    .span(6)
    .withTarget(instant(percentile75(spec.measure, '$__range')));
  if (spec.decimals !== undefined) {
    panel.decimals(spec.decimals);
  }
  return panel;
}

export function browserRows(): Row[] {
  return [
    {
      title: 'Now',
      panels: [
        count(
          browserPanels.visits,
          'Visits',
          'Visits that started in the time picked. A visit is one browser tab: it ends when the tab closes, or after a long pause.',
          eventsCounted(visitStarted, '$__range')
        ),
        count(
          browserPanels.pages,
          'Pages opened',
          'Pages opened in the time picked: loaded in full, or reached through a link inside the site.',
          eventsCounted(pageOpened, '$__range')
        ),
        count(
          browserPanels.errors,
          'Browser errors',
          "Errors that visitors' browsers met in the app's pages, in the time picked. Orange from the first one, which is worth a look in the row Errors.",
          `sum(count_over_time(${exceptions} [$__range]))`,
          1
        ),
        countByName(
          browserPanels.browsers,
          'Visits by browser',
          'Visits that started in the time picked, by the browser they used.',
          `sum by (browser_name) (count_over_time(${events} | logfmt | event_name=${visitStarted} [$__range]))`,
          '{{browser_name}}'
        ),
      ],
    },
    {
      title: 'Visits',
      panels: [
        linesOverTime(browserPanels.visitsOverTime, 'Visits and pages opened', [
          { expr: eventsCounted(visitStarted, '$__auto'), legend: 'visits' },
          { expr: eventsCounted(pageOpened, '$__auto'), legend: 'pages opened' },
        ]),
        linesOverTime(browserPanels.actions, "The app's own actions", [
          {
            expr: `sum by (event_name) (count_over_time(${events} | logfmt | event_name!~"faro[.].+|session_.+" [$__auto]))`,
            legend: '{{event_name}}',
          },
        ]),
      ],
    },
    {
      title: 'Speed',
      panels: [
        ...vitals.map(vital),
        linesOverTime(
          browserPanels.speedOverTime,
          'Speed over time, for three page loads in four',
          [
            { expr: percentile75('lcp', '$__auto'), legend: 'main content shown (LCP)' },
            { expr: percentile75('fcp', '$__auto'), legend: 'first content shown (FCP)' },
            { expr: percentile75('ttfb', '$__auto'), legend: "server's first byte (TTFB)" },
            { expr: percentile75('inp', '$__auto'), legend: 'answer to a tap (INP)' },
          ],
          'ms'
        ),
      ],
    },
    {
      title: 'Errors',
      panels: [
        linesOverTime(browserPanels.errorsByType, 'Browser errors, by type', [
          {
            expr: `sum by (type) (count_over_time(${exceptions} | logfmt [$__auto]))`,
            legend: '{{type}}',
          },
        ]),
        logLines(browserPanels.latestErrors, 'The latest browser errors', exceptions),
      ],
    },
  ];
}

export function browsersDashboard(): dashboard.Dashboard {
  return build('browsers', 'Browsers', browserRows())
    .time({ from: 'now-7d', to: 'now' })
    .withVariable(
      new dashboard.QueryVariableBuilder('app')
        .label('App')
        .datasource({ type: 'loki', uid: lokiUid })
        .query('label_values({source="browser"}, app_name)')
        .refresh(dashboard.VariableRefresh.OnTimeRangeChanged)
        .sort(dashboard.VariableSort.AlphabeticalAsc)
    )
    .build();
}
