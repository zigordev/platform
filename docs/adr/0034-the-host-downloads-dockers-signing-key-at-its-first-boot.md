# 0034. The host downloads Docker's signing key at its first boot

- Status: accepted
- Date: 2026-12-09
- Supersedes: the signing-key line of [0010](0010-docker-on-the-host-comes-from-dockers-own-repository.md)

## Context

The host gets every file under `host/root` through its user data, as [record 0009](0009-the-host-is-built-at-its-first-boot-and-rebuilt-on-a-change.md) says. AWS takes at most 16 KB of user data, "in raw form, before it is base64-encoded" (AWS's user data page, read 2026-12-09). The test of `infra/host` holds that as 21,848 characters of base64.

On 2026-12-09 the user data took 21,332 of those characters, measured with OpenTofu, so 516 were left: about 2%. The next change to a host file would likely not have fitted, and its pull request would have failed that test. Of the room in use:

| What                                                | Share |
| --------------------------------------------------- | ----: |
| The deploy script, `platform-deploy`                |   43% |
| Docker's signing key, `etc/apt/keyrings/docker.asc` |   22% |
| The backup script, `platform-backup`                |   12% |
| 23 smaller files                                    |   23% |

The key is 3,817 bytes of random data, so compression cannot shrink it. Its fingerprint is `9DC8 5822 9FC7 DD38 854A E2D8 8D81 803C 0EBF CD88`. On 2026-12-09 the file that Docker serves at `https://download.docker.com/linux/ubuntu/gpg` was byte for byte the file in git, SHA-256 `1500c1f56fa9e26b9b8f42452a553675796ade0807cdce11975eb98170b3a570`, and Docker's install page saved it to `/etc/apt/keyrings/docker.asc`, the same path. The first boot already installs Docker from `download.docker.com`, and already downloads docker-rollout and checks it against a pinned hash.

On 2026-12-09 the owner chose this option, "3: download the key", over the three below.

## Decision

- The setup downloads Docker's signing key from `https://download.docker.com/linux/ubuntu/gpg` at the first boot, before apt reads Docker's repository. It installs the key at `/etc/apt/keyrings/docker.asc` only when its SHA-256 matches the hash pinned in `platform-setup`. `host/root` holds no key.
- One function of the setup, `install_pinned`, makes every pinned download: docker-rollout and Docker's key. It refuses a file whose hash differs, says why, and leaves nothing behind.
- A file from outside that the host needs reaches it the same way, never inside the user data.

## Consequences

- The user data takes 16,888 of 21,848 characters, so 4,960 are left: about 23%.
- The trust stays the same. The hash in git limits it to that exact file, as the file in git did.
- If Docker changes the file, a new host's setup stops at the key until a pull request moves the hash, after a check that the new file still holds the key whose fingerprint record 0010 names. A running host keeps the key it has. With the file in git, a new key also needed a pull request.
- The first boot needs `download.docker.com` for the key, which it needed already for Docker.
- This change rebuilds the host once, as every change under `host/root` does.

## Alternatives considered

- **A machine image built by a pipeline**, the way a large company would do it: every file and package baked in, and a user data of a few lines. It ends the limit and speeds up boots, but brings a new tool, a new pipeline and a new image for every security update. EC2 Image Builder is offered at no cost, other than the AWS resources used (AWS's page, read 2026-12-09), such as the image's snapshot at $0.05 per GB-month in eu-west-1 (AWS's EBS prices, published 2026-12-08). Packer is under the Business Source License, not an open-source licence (its licence file, read 2026-12-09).
- **The host files in one S3 object**, which a short start script downloads and checks by its hash. It ends the limit, but adds a bucket, a permission and more steps to a first boot that already has a known race ([record 0013](0013-a-first-boot-that-misses-its-setup-is-repaired-through-systems-manager.md)). S3 in eu-west-1 costs $0.023 per GB-month and $0.004 per 10,000 requests (AWS's price list, published 2026-11-29), well under a cent a month for one file of about 50 KB. It is the next step when the room runs low again.
- **Leaving it** until the next change to a host file. It saves a rebuild, but that change, likely a fix to the deploy script, would wait for this work and carry it.
- **A check of the key's fingerprint instead of its hash.** It would accept the same key in a new wrapping, but needs gpg at that point of the setup, and differs from the way docker-rollout is checked.
