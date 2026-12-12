# 0040. The Docker proxy stops itself when Docker's socket stops answering

- Status: accepted
- Date: 2026-12-12
- Supersedes: none

## Context

[Record 0010](0010-docker-on-the-host-comes-from-dockers-own-repository.md) lets the automatic updates install Docker's updates every day, and Docker's `live-restore` keeps the containers running while Docker restarts. An update also replaces Docker's socket, `/var/run/docker.sock`, with a new file. The proxy of [record 0003](0003-the-docker-proxy-is-socket-proxy.md) mounts that file, and a container keeps the file it started with. So after an update, the proxy holds a socket that nothing answers.

That happened on 2026-12-12:

- At 06:24 UTC the host updated docker-ce from 29.10.1 to 29.10.2. From 06:24:34 every call of the proxy failed with `connection refused`, and its health check marked it unhealthy. Docker starts a container again when it stops, not when it is unhealthy.
- Traefik could no longer read the containers, so it kept routing to the addresses it knew. Alloy could no longer read the containers' log lines, so Loki got none.
- At 07:43 the playground's deploy replaced its containers. Traefik never learned their addresses, the new version failed its health check, and the version before came back at 07:47, on addresses in another order. Until 07:56 the playground's pages answered the API's JSON 404, and its API answered 502.
- From 07:49 the outside check passed again while the pages were still wrong, because `/health` reached the API, which answered 200.
- The next deploy, at 07:56, passed by chance: Docker gave the new containers the addresses of the old routes. At 08:13 a restart of the proxy, by hand with the owner's yes, ended it, and Traefik and Alloy reconnected by themselves.

socket-proxy has a watchdog for exactly this case, switched off by default. Every given number of seconds it opens a connection to the socket, and with `-stoponwatchdog` it stops when that fails, so that the container's restart policy starts it again. Version 1.14.0, which we pin, has it: read on the project's page and in its code on 2026-12-12.

On 2026-12-12 the owner chose this, option A, in the conversation, over the alternatives below.

## Decision

- The proxy runs with `-watchdoginterval=10` and `-stoponwatchdog`. Every 10 seconds it opens a connection to the socket. When that fails, it stops with exit code 10, and its `restart: unless-stopped` starts it again with the socket file of that moment.
- `stack/src/compose.test.ts` holds both flags and the restart policy.

## Consequences

- After an update of Docker, the proxy stops within 10 seconds, and Docker starts it again on the new socket: 100 milliseconds after it stops, because it ran for more than 10 seconds. If it stops while Docker itself is restarting, Docker starts it once it is back, the way it brings every container back after the host restarts. Traefik and Alloy then reconnect by themselves, as they did at 08:13 on 2026-12-12. Docker's own code says so, read on 2026-12-12.
- During those seconds Traefik still routes from what it knew. A deploy that lands in them can still fail its health check and bring the version before back.
- A proxy that cannot reach the socket no longer stays unhealthy. It stops, and while the socket still does not answer, each new start fails the proxy's own check at start-up and stops too. Docker doubles its wait before each new start, up to a minute. So a proxy that keeps restarting points at Docker itself, or at the socket's group.
- A check that passes writes no log line, so the short interval costs nothing.
- Tried on the laptop on 2026-12-12, with the pinned image, these flags and a stand-in socket that stopped answering: at its next check, 5 seconds later, the proxy stopped with exit code 10, and Docker started it again at once. While the socket stayed down, each new start stopped with exit code 2, with growing waits between them. The proxy was healthy 6 seconds after the socket answered again.
- The outside check still cannot tell which app answered. That is a decision of its own.

## Alternatives considered

- **A hook on the host that restarts the proxy after each update of Docker.** It acts at the moment of the update. But it is host setup, which reaches the running host only through a rebuild, and it misses a restart of Docker that no update causes.
- **Keep Docker out of the daily updates, and update it by hand.** No surprise restarts, but it reverses record 0010: Docker's fixes would wait for a person, and each update by hand would still need the proxy restarted.
- **Mount the socket's folder instead of the file.** That folder, `/run`, holds the sockets of every service on the host, so the proxy would see far more than Docker. Moving Docker's socket to a folder of its own changes the host's Docker setup and every tool that looks for the socket.
- **A container that restarts every unhealthy container.** It needs Docker's write access, which record 0003 keeps from every container.
- **The project's own example, a check once an hour.** It saves nothing, because a check that passes costs nothing, and it would leave the routes stale for up to an hour.
