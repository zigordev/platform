# 0033. Every source sends its metrics at most once a minute

- Status: accepted
- Date: 2026-12-08
- Supersedes: none

## Context

Grafana Cloud's free plan includes 10,000 billable series. Grafana's metrics pricing page, read on 2026-12-07, defines them as the higher of two numbers, each taken at the 95th percentile of the month: the active series, and the data points sent per minute divided by the data points a minute that each series includes. The usage data source gives that included amount as 1. A series sending one point every 10 seconds therefore counts as six.

On 2026-12-07 at about 20:30 UTC the stack had 1,500 to 2,500 active series but sent 4,560 data points a minute. Traefik sent 3,703 of them, 81%, from 674 series. Its `metrics.otlp.pushInterval` defaults to 10 seconds, in Traefik's documentation read on 2026-12-07, and `stack/compose.yaml` did not set it. The apps send once a minute, the default of the OpenTelemetry SDK that `@zigordev/otel` keeps, and the agent reads the host's numbers every 60 seconds.

December's billed figure was 5,903 on 2026-12-01 and 6,935 on 2026-12-07 at 09:00 UTC. During that day's disk outage, from 10:00 to 15:00 UTC, the points a minute reached 10,000 to 14,000, and the figure rose to 10,573 by 15:45. "A free limit is near" fired from 12:38. Nothing was dropped, but Grafana's pages do not say what the free plan does past its 10,000.

## Decision

- Everything that sends metrics to Grafana Cloud sends each series at most once a minute.
- Traefik sends its metrics every 60 seconds, through `TRAEFIK_METRICS_OTLP_PUSHINTERVAL: 60s` in `stack/compose.yaml`, on the laptop and on the host. `stack/src/compose.test.ts` holds it.
- A new source that sends more often by default is set to 60 seconds in the same pull request that adds it.

## Consequences

- Traefik's points a minute fall from about 3,700 to about 620, and the stack's from about 4,560 to about 1,480. The billed figure then follows the active series, a fifth to a quarter of the free amount.
- December's figure falls slowly, because the first week's 6,000 to 7,000 stay in the month's 95th percentile. January starts from the new level.
- Traefik's graphs on the Platform dashboard get one point a minute, like the apps' graphs, so a burst shorter than a minute shows as an average. No alert reads Traefik's numbers.
- Traefik restarts once when the change deploys, so requests fail for a few seconds.
- The runbook "A free limit is near" says which two numbers Grafana bills on, and how to tell which one is higher.

## Alternatives considered

- **Grafana Cloud Pro.** $19 a month, which includes 10,000 series, then from $6.50 per 1,000 more, on Grafana's pricing page on 2026-12-07. That is $228 a year, with 13 months of retention instead of 14 days, but Traefik would still send six times what it needs to.
- **Leave it.** The figure would stay near or over 10,000 for December, busy deploy days would push it up again, and the alert would keep sending emails.
- **Drop Traefik's duplicate histograms in the agent.** Traefik also sends the OpenTelemetry names of its request numbers, about 300 of its 674 series. A filter in the agent would remove them, but it is more configuration to keep, and the series are not what is billed today.
- **The way of a large platform.** A metrics pipeline that aggregates before it sends, such as Grafana's Adaptive Metrics, which estimated 475 series of savings here, with a resolution chosen per source. One setting is enough at this size.
