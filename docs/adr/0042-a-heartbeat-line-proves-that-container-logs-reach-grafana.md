# 0042. A heartbeat line proves that container logs reach Grafana

- Status: accepted
- Date: 2026-12-12
- Supersedes: none

## Context

On 2026-12-12, from 06:24 to 08:13 UTC, no container's log line reached Grafana, and no alert said so. An unattended update of Docker on the host had left the Docker proxy on a dead socket, as [record 0040](0040-the-docker-proxy-stops-itself-when-dockers-socket-stops-answering.md) says. Alloy, the telemetry agent, logged 1,310 times that it could not read Docker, once every 5 seconds. It kept running and kept sending metrics, so "Telemetry went silent", which watches the agent's own heartbeat series, stayed quiet. Once the proxy came back, the agent sent the missed lines with their original times, so the stored logs hide the gap.

Record 0040 makes the proxy heal that cause by itself. Other causes would still pass unseen: the agent's sign-in to Grafana's logs failing after a token change, a log stream that stops without an error, or a container that the agent no longer finds.

Three facts shaped the choice:

- Container log lines are too sparse for a plain "no lines" alert. In the 48 hours to 11:20 UTC on 2026-12-12, only 102 of 288 ten-minute windows held any line.
- A throwaway Alloy 1.22.0 that could not reach Docker still marked every part of its pipeline healthy, so its health says nothing here.
- Of the agent's own metrics, only `alloy_build_info` reaches Grafana Cloud.

## Decision

- A shared service, `logs-heartbeat`, writes one line a minute to its own log, on the laptop and on the host. It runs on the agent's image, so a host that runs the agent downloads nothing for it, and it is boxed in like every service.
- The alert "Container logs stopped" fires when no line of `logs-heartbeat` has reached Grafana's logs for 10 minutes: `absent_over_time({service_name="logs-heartbeat"}[10m])`. It arrives as a quiet push.
- An alert that reads the logs asks Loki about the moment of the check, with `queryType: 'instant'`. Without a type, Loki answers with a series over time: in a trial on the laptop on 2026-12-12, 602 points for 10 minutes instead of one number.

## Consequences

- The alert sees any break on the path from a container to Grafana's logs, in the Docker proxy, in the agent or in Grafana itself, whatever the cause. On 2026-12-12 it would have fired at about 06:35, 1 hour 38 minutes before the fix by hand.
- It says that the lines stopped, not why. Its runbook finds the cause on the host, because the agent's own lines do not reach Grafana either while it fires.
- A restart of the host stays inside the 10 minutes. A rebuild that takes longer fires the alert once, as a quiet push.
- What Grafana Cloud counts: about 2 MB of logs a month, beside about 0.4 GB in use of the 50 GB free, and one query a minute that reads only the heartbeat's own lines, inside the free allowance of 100 times the logs written. The first paid step is Pro, at $19 a month.
- The container uses about 1 MB of memory, inside its limit of 16 MB, and at most a twentieth of a processor.
- `stack/src/compose.test.ts` holds the service to the container rules, and `observability/src/alerts.test.ts` holds the alert to its service.

## Alternatives considered

- **The agent's own error counts.** Send two of Alloy's counters to Grafana Cloud, its failed reads of Docker (`prometheus_sd_refresh_failures_total`) and the lines it dropped, and alert while either rises. It needs no new container, names the cause, and would have fired on 2026-12-12. It sees only the failures that the agent counts: a stream that stops without an error, a container the agent no longer finds, or lines lost inside Grafana Cloud would pass unseen. It costs 1 to 3 series, beside 3,072 in use of the 10,000 free.
- **A canary, such as Grafana's Loki Canary.** Large teams run one beside the agent's counts: it writes lines, reads them back from Loki, and reports what went missing. It is open source under AGPL-3.0, and it would be one more program, with a sign-in that can read the logs. At this size, a heartbeat line and one alert give the same answer.
- **An alert on no container lines at all.** It would fire most of the day, because about two thirds of the ten-minute windows hold no line.
- **Nothing more.** Record 0040 heals the cause of 2026-12-12, and the outside check of [record 0041](0041-the-outside-check-fails-when-another-app-answers-a-products-address.md) wakes the owner when visitors are affected. Any other cause of lost logs would stay unseen until someone needs those logs, often in the middle of an incident.

The owner chose the heartbeat on 2026-12-12.
