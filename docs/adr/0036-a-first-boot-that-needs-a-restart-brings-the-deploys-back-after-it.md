# 0036. A first boot that needs a restart brings the deploys back after it

- Status: accepted
- Date: 2026-12-09
- Supersedes: none. The restart at the end of a first boot came with the user data of step 3.4, not with a record

## Context

A new host's first boot installs every update that came out after Canonical's image, then `platform-setup` brings back every recorded deploy, through `platform-redeploy.service`, and waits until it ends. Only then does cloud-init's `power_state` restart the host, when `/var/run/reboot-required` says that an update needs it.

The rebuild of 2026-12-09, [platform#130](https://github.com/zigordev/platform/pull/130), booted Canonical's newest image of 2026-12-05. Ubuntu published updates of glibc and dbus on 2026-12-08, and both need a restart. So the products came back, went away again when the host restarted at 11:26:14 UTC, and came back once more: the host was back at 11:29:11, and Kafka last, at 11:30:36. The rebuild of 2026-12-07 met no such update and did not restart. Canonical published a new image of Ubuntu 26.04 for arm64 about once a week from 2026-11-18 to 2026-12-05, and such updates land between two images often.

The pipeline's deploy of the same change reaches a new host early. On 2026-12-09 the host started at 11:10:31, the deploy of the shared services sent its command at 11:11:30, waited on the host for the end of the setup, and ended at 11:24:10. A restart ends every command in progress. Systems Manager runs a command again after a restart only when its own script asked for the restart with exit code 194; after any other restart, the command's status "might not be updated correctly" (AWS's page on handling reboots, read 2026-12-09).

On 2026-12-09 the owner chose to restart before the bring-back, in their words: "Let go with A for now".

## Decision

- When `/var/run/reboot-required` exists at the end of the first boot's setup, `bring_back_deploys` in `platform-setup` switches on `platform-redeploy.service` without starting it. It waits until no `platform-deploy` runs, checking every 5 seconds for 20 minutes at most, and ends. cloud-init then restarts the host, and the bring-back runs at the boot after the restart.
- Without that file, the setup brings the deploys back at once, as before, and the host does not restart.
- `test/host-files.test.ts` holds both, and ties the file the setup looks for to the condition of `power_state` in `infra/host/user_data.tf`.

## Consequences

- On a rebuild that needs a restart, the products come back once. On 2026-12-09 the restart would have started at about 11:24, when the pipeline's deploy ended, and not after a bring-back that it then undid.
- The pipeline's deploy of a rebuild is no longer cut by the restart. Before, the restart waited for the bring-back but not for that deploy, which could still be running.
- A deploy that Systems Manager hands to the host in the seconds between the end of the setup and the restart still dies with the restart, and its pipeline fails.
- The deploy of the shared services ends with the host's answer. A product's deploy then asks the product's address from outside for 120 seconds, so one that ends just before the restart may meet the restart and roll back. It could before too, because the bring-back waited for that deploy's lock, and the restart followed the bring-back.
- The wait of 20 minutes is longer than the 15 minutes a deploy command may run, `timeoutSeconds` in `infra/deploy/documents.tf`. A deploy that outlasts it dies with the restart, and `/var/log/cloud-init-output.log` says so.

## Alternatives considered

- **Restart at once, without waiting for deploys.** The shortest path, but the pipeline's deploy of the same change waits on the host from its first minutes, so the restart would cut it on nearly every such rebuild and turn `main` red.
- **No restart at the first boot**, leaving the update to the night's restart of record 0012. The smallest change, but the new library or kernel stays unused until the restart that unattended-upgrades schedules at its next daily run, up to about two days later.
- **Keep the restart after the bring-back.** No change, but the products come back and go away again, and a deploy in progress dies with the restart.
- **A baked image**, with EC2 Image Builder or Packer, so that a first boot installs nothing and needs no restart. Image Builder itself costs nothing, but its build server and each image's snapshot do, and record 0009 turned the approach down: it needs its own pipeline and a new tool. Packer is under the Business Source License since version 1.10.
