# 0035. The host runs with unlimited CPU credits

- Status: accepted
- Date: 2026-12-09
- Supersedes: none. Standard credits were chosen in `docs/cloud-first-deploy.md`, not in a record

## Context

The host is a t4g.medium, an instance that runs on credits. It earns 24 CPU credits an hour, keeps at most 576, and spends one credit for each minute that one of its 2 processors runs in full. What it earns pays for 20% of each processor, its baseline (AWS's credit table, read 2026-12-09). Since step 3.4 on 2026-11-23 it ran in standard mode, which holds the host to its baseline once its credits are spent. `docs/cloud-first-deploy.md` gave the reason: a cap rules out a charge for surplus credits.

In standard mode a new T4g instance starts with no credits, because AWS gives T4g instances no launch credits (AWS's page on standard mode, read 2026-12-09). So every first boot ran at 20% of each processor: the updates, Docker's install, and the start of the shared services and the products. The rebuild of 2026-12-09, [platform#130](https://github.com/zigordev/platform/pull/130), kept the products away for about 19.5 minutes. kafka-setup, which starts a Java program for each of its lines, took about 7 minutes in it, against 2.6 minutes on the old host that morning. On 2026-12-07 playground's API needed 64 seconds to start on a new host, which led to [toolkit's record 0071](https://github.com/zigordev/toolkit/blob/main/docs/adr/0071-apps-get-120-seconds-to-start-before-their-health-check-counts.md). On 2026-12-08 the host's processors were in use about 10% of the time, on the Platform dashboard.

In unlimited mode the host may spend credits it does not have, called surplus credits. AWS averages its use over 24 hours: while the average stays at or under the baseline, the credits it earns pay the surplus back, and nothing more is billed. Surplus is billed when it passes what the host can earn in 24 hours, 576 credits, and when the host stops, is terminated or goes back to standard. The price is $0.04 per vCPU-hour, one processor in full for an hour, for T4g on Linux, in every region (AWS's on-demand pricing page, read 2026-12-09).

On 2026-12-09 the owner chose this option, "A: unlimited", over the three below.

## Decision

- The host runs with unlimited CPU credits: `cpu_credits = "unlimited"` in `infra/host/host.tf`, which the test of `infra/host` holds.
- The budget alarm and the anomaly check of `infra/bootstrap` watch what it costs, and the runbook [Spending is unusual](../runbooks/spending-is-unusual.md) says how to find a surplus charge.

## Consequences

- A first boot can use both processors in full, so a rebuild takes less time. The next rebuild measures how much less.
- It costs nothing while the host's 24-hour average stays at or under 20% of each processor. A first boot of 20 minutes in full spends about 32 surplus credits, which the host pays back in about 3 hours at 10%. Billed at once, for example by a second rebuild within those hours, they cost about $0.02.
- The cap is gone. A process stuck at full speed on both processors for a month would add 1.6 vCPU × 730 hours × $0.04 = $46.72. The budget alarm, at $45 a month, forecast and spent, and the anomaly check, at $5 a day for one service, report it within days, and stop nothing. In standard mode the same process would have slowed every product to 20% instead.
- Grafana does not show credits. CloudWatch has them as `CPUCreditBalance`, `CPUSurplusCreditBalance` and `CPUSurplusCreditsCharged`.
- AWS changes the mode of a running host: the AWS provider calls `ModifyInstanceCreditSpecification`, the plan says the instance is updated in place, and the host neither restarts nor rebuilds.

## Alternatives considered

- **A host with fixed processors**, the way a large company runs production: no credits, always full speed. A c7g.large has the same 2 processors and 4 GiB for $0.0775 an hour, $56.58 a month, $29.72 more than the t4g.medium's $26.86. An m7g.medium costs $33.21 a month, but has 1 processor (AWS's price file for Ireland, read 2026-12-09). At about 10% in use, the host needs neither.
- **Standard credits, as before.** Free, with a cap, but every first boot runs at 20% of each processor, and a busy host slows every product.
- **Unlimited credits during the first boot only**, switched back to standard at the end of the setup. It keeps the cap in normal running, but the host's role would need `ec2:ModifyInstanceCreditSpecification` on its own instance, and OpenTofu would have to ignore the mode, so the code would no longer say what runs. Each switch back would also bill the first boot's surplus at once.
