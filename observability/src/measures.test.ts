import { readFileSync } from 'node:fs';
import type * as dashboard from '@grafana/grafana-foundation-sdk/dashboard';
import { describe, expect, it } from 'vitest';
import { oldestDumpAllowed, oldestRestoreTestAllowed } from './alerts.ts';
import { lastRestoreTestAge, newestDumpAge } from './dashboards.ts';
import {
  howEachIsMeasured,
  type Live,
  type Measured,
  measurePanels,
  measuresDashboard,
  monthlyBudgetUsd,
  type Target,
  targets,
  worstCaseWindow,
  worstDumpAgeAllowed,
} from './measures.ts';

interface Question {
  readonly expr?: string;
  readonly legendFormat?: string;
}

interface Thresholds {
  readonly steps?: readonly { readonly value: number | null; readonly color: string }[];
}

const model = measuresDashboard();

function panels(): dashboard.Panel[] {
  return (model.panels ?? []).filter((panel): panel is dashboard.Panel => panel.type !== 'row');
}

function rows(): string[] {
  return (model.panels ?? [])
    .filter((panel) => panel.type === 'row')
    .map((panel) => panel.title ?? '');
}

function panelOf(id: number): dashboard.Panel {
  const found = panels().find((panel) => panel.id === id);
  if (found === undefined) {
    throw new Error(`no panel ${id}`);
  }
  return found;
}

function questionOf(id: number): Question | undefined {
  return panelOf(id).targets?.[0] as Question | undefined;
}

function targetOf(id: number): Target {
  const found = targets.find((target) => target.panel === id);
  if (found === undefined) {
    throw new Error(`no target ${id}`);
  }
  return found;
}

function readings<K extends Target['reading']['kind']>(
  kind: K
): (Target & { readonly reading: Extract<Live | Measured, { kind: K }> })[] {
  return targets.filter(
    (target): target is Target & { readonly reading: Extract<Live | Measured, { kind: K }> } =>
      target.reading.kind === kind
  );
}

function repoFile(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
}

describe('the measures dashboard', () => {
  it('shows the nine targets of the plan in its order, then how each is measured', () => {
    expect(model.title).toBe('Measures');
    expect(rows()).toEqual(['The nine targets', 'How each is measured']);
    expect(panels().map((panel) => panel.title)).toEqual([
      'Laptop check',
      'Deploy steps by hand',
      'Rollback: failed requests',
      'Template to new product',
      'Worst data loss, 7 days',
      'Host rebuild',
      'Restore test age',
      'Rules without a check',
      "Last month's AWS bill",
      'How each is measured',
    ]);
    expect(targets.map((target) => target.panel)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(panelOf(measurePanels.howEachIsMeasured).type).toBe('text');
  });

  it('turns a target red once it no longer holds, green while it does, and paints no colour without a number', () => {
    for (const target of targets) {
      const thresholds = panelOf(target.panel).fieldConfig?.defaults?.thresholds as Thresholds;
      expect(thresholds.steps, target.title).toEqual([
        { value: null, color: 'transparent' },
        { value: 0, color: 'green' },
        { value: target.redFrom, color: 'red' },
      ]);
      const options = panelOf(target.panel).options as { colorMode?: string };
      expect(options.colorMode, target.title).toBe('background');
    }
  });

  it('reads a live target from the numbers the platform sends, and says it is live', () => {
    const live = readings('live');
    expect(live.map((target) => target.panel)).toEqual([
      measurePanels.dataLost,
      measurePanels.restoreTest,
    ]);
    for (const target of live) {
      expect(questionOf(target.panel)).toEqual(
        expect.objectContaining({ expr: target.reading.expr, legendFormat: 'Live' })
      );
    }
  });

  it('shows any other target as its last measurement, under the date it was taken', () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const target of readings('measured')) {
      const { value, on } = target.reading;
      expect(questionOf(target.panel)).toEqual(
        expect.objectContaining({ expr: `vector(${value})`, legendFormat: `Measured ${on}` })
      );
      expect(Number.isFinite(value) && value >= 0, target.title).toBe(true);
      expect(on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(new Date(`${on}T00:00:00Z`).toISOString().slice(0, 10)).toBe(on);
      expect(on <= today, target.title).toBe(true);
    }
  });

  it('holds the bill to the budget alarm of infra/bootstrap', () => {
    const budget = /monthly_budget_usd\s*=\s*(\d+)/.exec(repoFile('infra/bootstrap/locals.tf'));
    expect(Number(budget?.[1])).toBe(monthlyBudgetUsd);
    expect(targetOf(measurePanels.monthlyBill).redFrom).toBe(monthlyBudgetUsd);
  });

  it("allows the hourly dump its timer's minute and the agent's minute, and turns red long before its alert", () => {
    const timer = repoFile('host/root/etc/systemd/system/platform-backup.timer');
    expect(timer).toContain('OnCalendar=*-*-* *:17:00 UTC');
    expect(timer).toContain('AccuracySec=1min');
    expect(worstDumpAgeAllowed).toBeGreaterThan(60 * 60 + 60 + 60);
    expect(worstDumpAgeAllowed).toBeLessThan(oldestDumpAllowed);
    expect(targetOf(measurePanels.dataLost).redFrom).toBe(worstDumpAgeAllowed);
  });

  it('reads the backups from the same numbers as their alerts', () => {
    expect(questionOf(measurePanels.dataLost)?.expr).toBe(
      `max(max_over_time((${newestDumpAge})[${worstCaseWindow}:1m]))`
    );
    expect(questionOf(measurePanels.restoreTest)?.expr).toBe(`max(${lastRestoreTestAge})`);
    expect(targetOf(measurePanels.restoreTest).redFrom).toBe(oldestRestoreTestAllowed);
  });

  it('says on the dashboard itself how each target is measured, and links the page that says how to measure it again', () => {
    const content = (panelOf(measurePanels.howEachIsMeasured).options as { content?: string })
      .content;
    expect(content).toBe(howEachIsMeasured());
    for (const target of targets) {
      expect(content).toContain(`**${target.goal}**`);
      expect(content).toContain(target.reading.how);
      expect(panelOf(target.panel).description).toContain(target.reading.how);
    }
    expect(content).toContain('https://github.com/zigordev/platform/blob/main/docs/measures.md');
  });

  it('has a page in docs that names each target, whether it is live or recorded, and when it was recorded', () => {
    const page = repoFile('docs/measures.md');
    const table = page.split('\n').map((line) => line.split('|').map((cell) => cell.trim()));
    for (const target of targets) {
      const row = table.find((cells) => cells[1] === String(target.panel));
      const read = target.reading.kind === 'live' ? 'Live' : 'Recorded';
      expect(row?.slice(3, 5), target.title).toEqual([target.title, read]);
    }
    for (const target of readings('measured')) {
      const heading = `${target.panel}. ${target.title}\n`;
      const section = page.split('\n## ').find((part) => part.startsWith(heading));
      expect(section, target.title).toContain(`On ${target.reading.on} `);
    }
  });
});
