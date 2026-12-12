# 0041. The outside check fails when another app answers a product's address

- Status: accepted
- Date: 2026-12-12
- Supersedes: none

## Context

Every live product has an outside check, which `docs/cloud-first-deploy.md` describes: Grafana Cloud calls `https://<product>.zigordev.com/health` every 5 minutes, from Frankfurt and from London, and a call over TLS passes on any answer from 200 to 299.

On 2026-12-12 that was not enough. Traefik routed from container addresses that were out of date, as [record 0040](0040-the-docker-proxy-stops-itself-when-dockers-socket-stops-answering.md) says. After a rollback at 07:47 UTC, the playground's API took the old address of its web app. Until 07:56 the playground's pages answered the API's JSON 404, but from 07:49 the outside check passed, because the API answers its own `/health` with 200. No alert fired.

Every app's `/health` already names the app that answers: `{"status":"ok","service":"playground-web",…}`. The deploy reads the same answer for its version.

On 2026-12-12 the owner chose this option over the alternatives below, after their facts were read on Grafana's own pages that day.

## Decision

- Each live product in `infra/products.json` names the app that answers its `/health` in `answeredBy`: `playground-web` for the playground, and `notifications-api` for notifications, which has no web app.
- The outside check fails unless the answer holds `"service":"<answeredBy>"`, through the check's setting `fail_if_body_not_matches_regexp`.
- A live product without a valid `answeredBy` stops the plan of `infra/grafana`, with a message that says what to add. The stack's tests hold both.

## Consequences

- An address that another app answers fails its check from both places at the next call, at most 5 minutes later. Once it has failed for 5 minutes, the alert "An app cannot be reached from outside" fires, with its runbook, so within about 10 minutes of the fault.
- Tried on the laptop on 2026-12-12 with the HTTP prober of Prometheus's blackbox exporter, which Grafana's agent runs for its HTTP checks, as the agent's code shows. Notifications' `/health` answered 200 and failed under the playground's rule, with the log line `Body did not match regular expression`, and each product passed under its own rule.
- It costs nothing, because the check runs as often as before. On 2026-12-12 Grafana's free tier includes 100,000 API test runs a month. The two products use 34,560: 2 places every 5 minutes are 17,280 a product, so the free runs cover five products. The first paid step is Grafana Pro at $19 a month, which includes the same runs, and then from $5 per 10,000.
- Only the route of `/health` is checked. A fault that breaks only another route, such as the playground's `/api/*`, which answered 502 on 2026-12-12, stays unseen by this check.
- A product that renames the app that answers its `/health` also changes its `answeredBy` here, or its check fails, as the runbook says.
- A product that goes live needs this one field more. `docs/cloud-first-deploy.md` says so where it says to set `"live": true`.

## Alternatives considered

- **One check with several requests, on `/health` and an API address.** It would also catch a broken API route, and it should cost the same while a run stays under a minute. But the only public API address that names its app today is the template's example, `/api/v1/hello`, which answers `Hello from playground-api`, and notifications has already removed it. So the template and every product would need an address kept for this check first, and these checks write more metrics.
- **A real-browser check that opens the home page and looks for a known text.** It is the closest to a visitor. But browser runs are counted apart: 10,000 a month are free, and one product at today's rate needs 17,280. Both products would make 34,560 a month, 24,560 more than the 10,000 that Pro includes, which at the first price of $50 per 10,000 is about $123 a month on top of Pro's $19, on 2026-12-12. A change of that text breaks the check.
- **An alert on the ingress's own error rate.** It would have seen the 502s of `/api/*`, but not pages that the wrong app answered with 404, and it sees nothing without visitors.
