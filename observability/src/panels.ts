import type * as cog from '@grafana/grafana-foundation-sdk/cog';
import * as common from '@grafana/grafana-foundation-sdk/common';
import * as dashboard from '@grafana/grafana-foundation-sdk/dashboard';
import * as logs from '@grafana/grafana-foundation-sdk/logs';
import * as loki from '@grafana/grafana-foundation-sdk/loki';
import * as prometheus from '@grafana/grafana-foundation-sdk/prometheus';
import * as stat from '@grafana/grafana-foundation-sdk/stat';
import * as text from '@grafana/grafana-foundation-sdk/text';
import * as timeseries from '@grafana/grafana-foundation-sdk/timeseries';
import { lokiUid, prometheusUid, usageUid } from './resources.ts';

export type Panel = cog.Builder<dashboard.Panel>;

export interface Query {
  readonly expr: string;
  readonly legend: string;
}

export interface Source {
  readonly type: string;
  readonly uid: string;
}

export const metrics: Source = { type: 'prometheus', uid: prometheusUid };
export const usage: Source = { type: 'prometheus', uid: usageUid };
export const lines: Source = { type: 'loki', uid: lokiUid };

function refId(index: number): string {
  return String.fromCharCode(65 + index);
}

export function number(
  id: number,
  title: string,
  unit: string,
  expr: string,
  source: Source = metrics,
  description?: string
): Panel {
  const panel = new stat.PanelBuilder()
    .id(id)
    .title(title)
    .datasource(source)
    .unit(unit)
    .height(4)
    .span(6)
    .withTarget(new prometheus.DataqueryBuilder().expr(expr).instant().refId('A'));
  if (description !== undefined) {
    panel.description(description);
  }
  return panel;
}

export function name(id: number, title: string, expr: string, legend: string): Panel {
  return new stat.PanelBuilder()
    .id(id)
    .title(title)
    .datasource(metrics)
    .textMode(common.BigValueTextMode.Name)
    .height(4)
    .span(6)
    .withTarget(
      new prometheus.DataqueryBuilder().expr(expr).legendFormat(legend).instant().refId('A')
    );
}

function legend(): common.VizLegendOptionsBuilder {
  return new common.VizLegendOptionsBuilder()
    .showLegend(true)
    .displayMode(common.LegendDisplayMode.List)
    .placement(common.LegendPlacement.Bottom);
}

export function overTime(
  id: number,
  title: string,
  unit: string,
  queries: readonly Query[],
  source: Source = metrics
): Panel {
  const panel = new timeseries.PanelBuilder()
    .id(id)
    .title(title)
    .datasource(source)
    .unit(unit)
    .legend(legend())
    .height(8)
    .span(12);
  queries.forEach((query, index) => {
    panel.withTarget(
      new prometheus.DataqueryBuilder()
        .expr(query.expr)
        .legendFormat(query.legend)
        .refId(refId(index))
    );
  });
  return panel;
}

export function linesOverTime(
  id: number,
  title: string,
  queries: readonly Query[],
  unit = 'short'
): Panel {
  const panel = new timeseries.PanelBuilder()
    .id(id)
    .title(title)
    .datasource(lines)
    .unit(unit)
    .legend(legend())
    .height(8)
    .span(12);
  queries.forEach((query, index) => {
    panel.withTarget(
      new loki.DataqueryBuilder().expr(query.expr).legendFormat(query.legend).refId(refId(index))
    );
  });
  return panel;
}

export function logLines(id: number, title: string, expr: string): Panel {
  return new logs.PanelBuilder()
    .id(id)
    .title(title)
    .datasource(lines)
    .height(10)
    .span(24)
    .withTarget(new loki.DataqueryBuilder().expr(expr).maxLines(200).refId('A'));
}

export interface Goal {
  readonly id: number;
  readonly title: string;
  readonly description: string;
  readonly unit: string;
  readonly decimals?: number;
  readonly redFrom: number;
  readonly query?: Query;
  readonly noValue: string;
}

export function goal(spec: Goal): Panel {
  const panel = new stat.PanelBuilder()
    .id(spec.id)
    .title(spec.title)
    .description(spec.description)
    .datasource(metrics)
    .unit(spec.unit)
    .noValue(spec.noValue)
    .textMode(common.BigValueTextMode.ValueAndName)
    .colorMode(
      spec.query === undefined ? common.BigValueColorMode.None : common.BigValueColorMode.Background
    )
    .graphMode(common.BigValueGraphMode.None)
    .text(new common.VizTextDisplayOptionsBuilder().titleSize(14))
    .thresholds(
      new dashboard.ThresholdsConfigBuilder().mode(dashboard.ThresholdsMode.Absolute).steps([
        { value: null, color: 'transparent' },
        { value: 0, color: 'green' },
        { value: spec.redFrom, color: 'red' },
      ])
    )
    .height(5)
    .span(6);
  if (spec.decimals !== undefined) {
    panel.decimals(spec.decimals);
  }
  if (spec.query !== undefined) {
    panel.withTarget(
      new prometheus.DataqueryBuilder()
        .expr(spec.query.expr)
        .legendFormat(spec.query.legend)
        .instant()
        .refId('A')
    );
  }
  return panel;
}

export function notes(id: number, title: string, markdown: string): Panel {
  return new text.PanelBuilder()
    .id(id)
    .title(title)
    .mode(text.TextMode.Markdown)
    .content(markdown)
    .height(20)
    .span(24);
}
