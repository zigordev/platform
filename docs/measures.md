# Measure the ten targets

The plan sets ten targets for the platform. The dashboard Measures in Grafana, folder `zigordev`, shows each one as a number: green while it holds, and red when it does not. Two of them read the platform's numbers live. Seven show their last measurement, under the date it was taken. One waits for CV, the first product made after the platform is finished, and says so.

This page says how each target is measured, and how to take a recorded one again. The numbers live in `observability/src/measures.ts`. To record a new measurement, change the target's `value` and `on` there, and its `how` when the numbers in it changed. The dashboard reaches Grafana Cloud with the next push, which waits for the owner's approval.

| #   | Target                                                                                                              | On the dashboard          | Read            |
| --- | ------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------------- |
| 1   | A merge reaches production in under 10 minutes                                                                      | Merge to production       | Recorded        |
| 2   | The full check on the laptop takes under 10 minutes                                                                 | Laptop check              | Recorded        |
| 3   | A deploy needs no step by hand                                                                                      | Deploy steps by hand      | Recorded        |
| 4   | A failed deploy rolls back by itself, with no failed request                                                        | Rollback: failed requests | Recorded        |
| 5   | A new product runs on the laptop within 1 hour of starting from the template, with no change to toolkit or platform | Template to new product   | When CV is made |
| 6   | At most 1 hour of data is lost in the worst case                                                                    | Worst data loss, 7 days   | Live            |
| 7   | The host is rebuilt from nothing, with every app running, within 1 hour                                             | Host rebuild              | Recorded        |
| 8   | The newest backup is restored and checked every month                                                               | Restore test age          | Live            |
| 9   | Every rule names the check that enforces it                                                                         | Rules without a check     | Recorded        |
| 10  | The monthly bill stays within the budget for the size of the platform                                               | Last month's AWS bill     | Recorded        |

Take a recorded one again when what it measures changes, and at least once a month. Each section below says how.

## 1. Merge to production

The median time from a merge to the end of its deploy, over a product's last 20 deploys. The panel shows playground, the product made of the whole template, because a new product will look like it.

On 2026-12-15 playground's median was 562 s, 9.4 minutes, and 13 of its last 20 deploys, from 2026-12-09 to 2026-12-14, took under 10 minutes. The notifications service's median was 4.4 minutes, and 17 of its 20 took under 10. So the target holds.

On 2026-12-10 it did not hold for playground: its median was 817 s, 13.6 minutes, and 9 of its 20 deploys took under 10 minutes. Over its last 8 deploys then, the wait before a run's first job started took 0 to 11 minutes, the checks 2 to 5, the images 1 to 2, and the deploy 2 to 8. The deploys over 10 minutes were all Renovate's updates merging one after another: the runs on `main` share one group, so each waits for the one before. Since toolkit's record 0077 of 2026-12-10, Renovate brings patch and minor updates once a week, in one pull request, so fewer runs wait.

To take it again, run this for each product, with its name in place of `playground`:

```bash
for id in $(gh run list --repo zigordev/playground --branch main --workflow CI --status success --limit 20 --json databaseId --jq '.[].databaseId'); do
  gh run view "$id" --repo zigordev/playground --json createdAt,jobs --jq '(.createdAt | fromdate) as $merged | [.jobs[] | select(.name == "Deploy / Deploy" and .conclusion == "success") | (.completedAt | fromdate) - $merged] | first // empty'
done | sort -n | awk '$1 < 600 { under++ } { seconds[NR] = $1 } END { print NR " deploys, median " (seconds[int((NR + 1) / 2)] + seconds[int(NR / 2) + 1]) / 2 " s, " under + 0 " under 600 s" }'
```

A run starts within seconds of its merge, so the run's start stands for the merge.

## 2. Laptop check

The time that `pnpm check` prints at its end, in the slowest of the repos. It runs what CI runs.

On 2026-12-10 it printed `check took 93 s` in platform, the slowest of the four. toolkit took 68 s, playground 46 s and notifications 32 s.

To take it again, in each repo's folder on an up-to-date `main`, with Docker running, run `pnpm check` and read its last line. The panel shows the slowest.

## 3. Deploy steps by hand

The number of steps that someone has to take between a merge and the new version running. A rule on the environment `production` of a deploy target, such as a required reviewer or a wait timer, would be one.

On 2026-12-10 the environment `production` of platform, playground and notifications asked only that the run comes from `main`, so every merge deployed by itself: 0 steps.

To take it again:

```bash
for repo in platform playground notifications; do gh api "repos/zigordev/$repo/environments/production" --jq "\"$repo: \" + ([.protection_rules[].type] | join(\",\"))"; done
```

Each line must end in `branch_policy` alone. The environment `infrastructure`, where the owner approves an apply or a push to Grafana Cloud, is no deploy step: it guards a change to the platform itself, as the core rules ask.

## 4. Rollback: failed requests

The number of requests that fail while a deploy that failed puts the version before back.

On 2026-12-11 the rollback drill of step 7.1 took it on the notifications service in production: none of the 1,097 answers taken through the drill failed. The workflow asked for the rollback 120 s after the host's `deployed`, and the host answered `rolled-back` 51 s later.

To take it again, run the drill in the [rollback runbook](runbooks/rollback.md). Its probe counts the answers that failed, and its table "Last runs" holds every result.

## 5. Template to new product

The time from starting a new product from the template to the product running on the laptop, with no change to toolkit or platform. Nobody has measured it yet. It is measured when CV, the first product after the platform is finished, is made with the skill `new-product`. That copy takes the place of step 7.3 of the plan, which the owner removed on 2026-12-14. Until then the panel says `Measured when CV is made`.

## 6. Worst data loss, 7 days

The oldest that the newest dump of any product grew in the last 7 days. The panel reads it live from the times that the backup script writes on the host, so there is nothing to record.

A dump runs every hour at minute 17. Its timer may start it a minute late, and the agent reads its time once a minute. So the panel turns red past 65 minutes, which means that a dump was missed or late. The alert "A backup is too old" fires past 2 hours, and its runbook says what to do. The Platform dashboard shows each product's dump age over time.

## 7. Host rebuild

The time from the moment the products stop answering to the moment every product answers again on a host rebuilt from nothing.

On 2026-12-09 the rebuild of [platform#132](https://github.com/zigordev/platform/pull/132) took 445 s, 7 minutes 25 seconds. The products stopped answering at 17:35:54 UTC, the new host started at 17:36:40, and every product answered again at 17:43:19.

To take it again, watch the next rebuild. A change to a file under `host/root` rebuilds the host, and so does raising the number in `host/root/etc/platform/generation`, as record 0023 says. Each waits for the owner's approval of the apply. From the moment the owner approves, run this in a terminal and stop it with Ctrl-C once every product has answered `200` for a few minutes:

```bash
while true; do printf '%s' "$(date -u +%T)"; for product in playground notifications; do printf ' %s=%s' "$product" "$(curl -s -o /dev/null -m 5 -w '%{http_code}' "https://$product.zigordev.com/health")"; done; echo; sleep 10; done
```

## 8. Restore test age

The age of the oldest of the products' last good restore tests. The panel reads it live, so there is nothing to record.

The test runs on the 1st of each month at 04:00 UTC, and an hour after each boot. The panel turns red past 35 days, when the alert "A restore test is too old" fires. The Platform dashboard shows each product's over time.

## 9. Rules without a check

The number of rules that no check enforces. A rule is one of the numbered rules of the core rules, or one of the changes listed under "What waits for the owner" and "Two things a session never does". A check is a row of the table "What enforces each rule", a permission rule in `.claude/settings.json`, or a refusal of the guard hook in `.claude/hooks/guard.mjs`.

On 2026-12-10 three rules had no check, all of them changes that wait for the owner:

- a tool, library or service the handbook does not list yet,
- a new major version of a dependency,
- a message on a pull request or an issue that the task is not about.

To take it again, read the core rules, the permission rules and the guard hook in toolkit, at the version that `@zigordev/dev` installs here, and count again.

## 10. Last month's AWS bill

The total of AWS's bill for the last whole month. The panel turns red at the budget, `monthly_budget_usd` in `infra/bootstrap/locals.tf`, which the budget alarm uses too. A test holds the two together.

On 2026-12-10 the bill for November 2026, the month the host started, was $27.60. A whole month at the platform's size that day comes to about $38.

To take it again, after the 3rd of the month, read last month's total in the AWS console, under Billing and Cost Management, Bills. Or ask Cost Explorer, which charges $0.01 for each call, with the month in place of the dates:

```bash
AWS_PROFILE=platform-ops aws ce get-cost-and-usage --time-period Start=2026-11-01,End=2026-12-01 --granularity MONTHLY --metrics UnblendedCost --query 'ResultsByTime[0].Total.UnblendedCost.Amount' --output text
```
