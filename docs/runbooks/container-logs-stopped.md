# Container logs stopped

## What it means

No line of the heartbeat service, `logs-heartbeat`, has reached Grafana's logs for 10 minutes. The heartbeat writes one line a minute to its own log, and its line travels the same way as the log line of every container: from Docker, through the Docker proxy, to the telemetry agent, Alloy, and on to Grafana. So when its line stops arriving, the other containers' lines are likely not arriving either. [Record 0042](../adr/0042-a-heartbeat-line-proves-that-container-logs-reach-grafana.md) says why we watch the logs this way.

The apps themselves may be fine, and their metrics and traces may still arrive. This alert says that we cannot read what the apps write. It arrives as a quiet push: when visitors are affected, [An app cannot be reached from outside](app-cannot-be-reached-from-outside.md) wakes the owner.

Once the path works again, the agent reads the lines it missed from Docker's own log files and sends them with their original times. The logs then fill the gap, so a search of the outage can show lines that did not exist while the alert fired.

## How to check

1. Open the alert's panel. It is on the Platform dashboard: "Log lines by service". It shows when the lines of `logs-heartbeat`, and of every other service, stopped.
2. Look at the other alerts. When [Telemetry went silent](telemetry-went-silent.md) fires too, the agent itself is down: follow that page first.
3. See whether the heartbeat runs: `sudo docker ps --filter name=logs-heartbeat`. Its status has to say `healthy`. On the laptop, run the same without `sudo`.
4. See whether the Docker proxy is healthy: `sudo docker ps --filter name=docker-proxy`.
5. Read what the agent says about itself, on the host, because its own lines do not reach Grafana either while this alert fires: `sudo docker logs --since 30m $(sudo docker ps --quiet --filter label=com.docker.compose.service=alloy)`.
   - `Unable to refresh target groups` or `error inspecting Docker container` means the agent cannot read Docker.
   - `final error sending batch` means Grafana refuses the lines or cannot be reached. The status beside it says which: `401` and `403` are the sign-in, `429` is a limit, and `5..` is Grafana itself.
6. In production: see whether Grafana Cloud's logs work, on its own status page.

## How to fix

| What you found                                                       | What to do                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The heartbeat's container is not running                             | On the laptop, `pnpm local:up` starts it again. On the host, the deploy of the shared services does. Only the heartbeat's own lines were missing, so the other logs are complete                                                                                               |
| The Docker proxy is unhealthy, or the agent cannot read Docker       | The proxy stops itself when Docker's socket stops answering, and Docker starts it again, as [record 0040](../adr/0040-the-docker-proxy-stops-itself-when-dockers-socket-stops-answering.md) says. When it stays unhealthy, `sudo docker logs platform-docker-proxy-1` says why |
| The agent's log says `final error sending batch` with `401` or `403` | The agent's sign-in to Grafana's logs is wrong. A new set of tokens is a pull request that raises `local.rotation` in `infra/grafana-cloud`, as [record 0016](../adr/0016-the-code-makes-grafanas-tokens-from-the-owners-one-token.md) says                                    |
| The agent's log says `final error sending batch` with `429`          | Grafana Cloud refuses more lines. The panel "Logs, this month" on the Usage dashboard shows how much of the free limit is in use, and [A free limit is near](free-limit-is-near.md) says what to do                                                                            |
| Grafana Cloud's logs are down                                        | Wait until its status page says they work again. Lines that the agent could not send in that time may be lost                                                                                                                                                                  |
