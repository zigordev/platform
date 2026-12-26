# 0044. The memory limits of everything on the host fit its memory

- Status: accepted
- Date: 2026-12-26
- Supersedes: none

## Context

Every container on the host has a memory limit, and all the limits together are what the machine has promised. When they pass the memory that it has and everything peaks at once, Linux stops a container that did nothing wrong.

Nothing checked that. On 2026-12-23, the day of the CV's first deploy, a measurement by hand showed that the limits came to 3,024 MiB of the host's 3,823 MiB, and that the CV with the template's limits, 896 MiB, would make them 3,920 MiB. The owner chose smaller limits for the CV, 640 MiB. The memory in use had not shown it, because all the containers together used 1,115 MiB of what they were promised.

Since the playground left the host, the limits come to 2,768 MiB: 1,616 for the shared services, 512 for notifications and 640 for the CV. More products are to come.

## Decision

- The memory limits of all containers that stay up on the host come to no more than the memory that the machine has. A job does not count, because it ends.
- A product's entry in `infra/products.json` says its share as `"memory"`: the `mem_limit` of its containers that stay up, added up, in MiB.
- `test/host-memory.test.ts` adds these to the limits of the shared services, which it reads from the compose files, and fails `pnpm check` when the sum passes the memory of the machine. So the change that brings a new product here says at once whether it fits, long before its first deploy.
- When a product does not fit, the owner chooses: smaller limits, or the next size of the host.

## Consequences

- One more product with the template's limits fits today. The one after it does not.
- The next size, a t4g.large with 8 GiB, costs $0.0736 an hour in Ireland, so $53.73 a month of 730 hours in place of $26.86 (AWS's price list, published on 2026-12-24). It changes in place, and the products are away for a few minutes. The budget of $45 a month moves with it. The test then needs the new machine's memory, which is a little less than its name says.
- A product that changes a limit changes its number here too. Nothing compares the two, so a forgotten change shows only in the real limits, `container_spec_memory_limit_bytes` in Grafana.
- The sum leaves out two things. The system itself used about 640 MiB on 2026-12-23. And in a deploy, the new container runs beside the old one until it is healthy. So the rule keeps the promises honest, and the alert at 85% of the memory in use watches the rest.

## Alternatives considered

- **Look only at the memory in use.** The alert "The host is filling up" does that, at 85%. It says nothing before the day when everything peaks at once.
- **Let the host refuse a deploy that does not fit.** It sees the real limits, but only on the day of the first deploy, after all the work. A change of the deploy script also rebuilds the host.
- **An alert on the sum of the real limits.** It would find a forgotten change, but only after the deploy. It can join this rule later.
