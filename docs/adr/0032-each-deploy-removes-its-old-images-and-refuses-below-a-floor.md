# 0032. Each deploy removes its old images, and refuses below a floor

- Status: accepted
- Date: 2026-12-07
- Supersedes: none

## Context

The data disk, 20 GB, holds every Docker volume and, since record 0031, containerd's store of images. Each deploy pulls a product's new images and tags them with the commit. Only `platform-docker-cleanup.timer` removed old images, every night at 04:30 UTC, and only the unused ones older than 7 days.

On 2026-12-07 a batch of 35 updates, the day's security fixes and Renovate's own merges deployed the products many times within a few hours. The disk had held about 9.2 GB free for weeks. It had 7.8 GB at 08:00 UTC, 4.35 GB at 12:00 and none at about 13:20. "The host is filling up" fired at 12:54. Then playground's PostgreSQL looped in recovery, the Kafka broker stopped and notifications went away. The owner freed 12.5 GB by hand with `docker image prune`, and everything was back by 13:46.

A trial on Docker 29.10.1 with containerd's store showed three things. Removing an image's last tag also removes the digest name its pull made, and frees the layers no other image shares. Removing a tag of an image that another tag keeps only drops the name. The image of a running container cannot be removed without force.

## Decision

- After a deploy has passed every step and been recorded, `platform-deploy` removes the product's own images, `ghcr.io/zigordev/<app>` for each app of the target, whose tag is neither the new commit nor the one before and whose digest neither version uses. It never forces a removal. An image that will not go stays for the nightly cleanup, and the deploy still counts.
- Before it downloads a new version, it checks the free space of the store of images, `/var/lib/containerd`. Below 3,072 MB it first removes the same old images, keeping the running version and the one before. If the space is still short, it refuses with `no-room`, and nothing changes.
- A deploy of the commit that runs, a rollback and the bring-back at boot skip that check, because their images are already on the host.
- The nightly cleanup stays, for the images of others, such as PostgreSQL's.

## Consequences

- The disk holds at most two versions of each image of ours, however many deploys a day brings, and a rollback still finds its images on the host.
- A deploy that would fill the disk fails in the pipeline as `refused: no-room`, before the databases run short.
- A rebuilt host still keeps its images, as record 0031 wants.
- The change rebuilds the host once.
- The user data grew from 20,584 to 21,332 of the 21,848 characters of base64 that EC2 takes. The next sizeable change under `host/root` needs another way to reach the host.
- The images of others still wait for the nightly cleanup, so many updates to them in one day can still fill the disk, and the alert stays the warning.
- `toolkit`'s delivery handbook lists `no-room` among the reasons a deploy is refused.

## Alternatives considered

- **The nightly cleanup keeps 1 day instead of 7.** A one-line change, but it runs at 04:30 UTC, and on 2026-12-07 the disk filled between 08:00 and 13:20, so it would not have helped.
- **containerd's store moves back to the system disk**, which has 20 GB with 16.7 GB free. Images could no longer starve the databases, but a rebuilt host would download every image again, which record 0031 ended, and a full system disk can stop Docker.
- **The data disk grows from 20 to 40 GB.** It needs no rebuild, but it costs $1.76 a month more, at $0.088 per GB-month for gp3 in eu-west-1 in AWS's price list on 2026-12-07, and it only moves the limit: a busy enough day fills it again.
- **The way of a large platform.** Images and data stores never share a disk, and the container runtime deletes the least-used images once a disk passes a threshold, as Kubernetes does from 85% by default. This host has one data disk and no such runtime, so the deploy does that work for its own images.
