# 0043. A product's private files live in a bucket that each deploy copies to the host

- Status: accepted
- Date: 2026-12-23
- Supersedes: none

## Context

The CV shows the owner's photo on its home page. The photo must never enter git or an image, because every zigordev repo and every image of ours is public. The CV's web app serves the file that `PHOTO_FILE` names at `/photo`, and a neutral stand-in while there is none. So the file has to reach the host another way. The owner must be able to change it or take it down, and only what serves it may read it.

The host already reads each product's secrets from Parameter Store at every deploy, through its own role, and no product touches AWS itself. A parameter is a setting, not a file: a standard one holds at most 4 KB, and an advanced one 8 KB, at $0.05 a month each. The photo is a WebP of up to 20 KB.

## Decision

- A product's private files live in one private bucket, `zigordev-platform-product-files`, under the product's name, as `<product>/<file>`, with no folder below it. A file's name holds only letters, digits, dots, dashes and underscores, and starts with a letter or a digit.
- The bucket blocks every kind of public access, refuses a request without TLS, encrypts with S3's own keys and keeps no old versions. `infra/deploy` makes it, and code never empties it.
- The owner uploads and deletes the files with the profile `platform-ops`. Nothing else writes there.
- The host may list and read a product's path only when the product's entry in `infra/products.json` says `"files": true` beside its `"deploy"`. While no entry says so, the host may read nothing in the bucket.
- When a product's compose files bind its `files` folder, the folder beside them, `platform-deploy` fills that folder from the product's path before anything starts. It downloads each file, checks its size against the bucket's list, and removes a file that the bucket no longer holds. It does this at every deploy, rollback and bring-back. Once a deploy has passed, only the release that runs keeps its files.
- A list that fails or a file that arrives short refuses the deploy with `unreachable`, and a name outside the rule refuses it with `bad-input`, before anything changes. The log names each file and its size, never what it holds.

## Consequences

- A product keeps a file out of git and out of its images with one line in its compose files, `./files:/files:ro`, and `"files": true` in its entry. The CV is the first, from step 23 of its plan. No other product changes.
- Taking a file down takes two steps: delete it from the bucket, then deploy again. With no old versions, a deleted file is gone, so the owner keeps the original.
- Nothing caps a file's size. Only the owner uploads, and the photo stays under 20 KB, but a very large upload would fill the data disk at the next deploy, before the deploy's check of its free space.
- A deploy of such a product depends on S3 as it depends on Parameter Store. When S3 does not answer, the deploy changes nothing, and the files on the host stay as they were.
- The host's user data grows by about 1,100 of its 21,848 characters, to about 17,830. So this change rebuilds the host once, as [record 0009](0009-the-host-is-built-at-its-first-boot-and-rebuilt-on-a-change.md) says, and the playground, notifications and Kafka start again cold.
- What AWS counts, at its prices for Ireland read on 2026-12-23: $0.023 per GB-month stored, $0.005 per 1,000 lists and $0.0004 per 1,000 downloads. Data from S3 to the host in the same region costs nothing. A photo of 20 KB, at 100 deploys a month, costs well under a cent.

## Alternatives considered

- **The large-company way: the orchestrator mounts the file into the container**, for example a secrets driver on Kubernetes, or a sidecar that syncs from object storage. It needs an orchestrator that this platform does not run. The deploy script already prepares each release, so it copies the file there.
- **Git, or the image.** Both are public, and a file stays in git's history for good.
- **Parameter Store.** Too small for a photo, and meant for settings.
- **The app reads S3 itself.** Every product would carry an AWS client and a cloud sign-in, and would run differently on the laptop. This way the apps never touch AWS.
- **A step in each target's command document.** It would split the deploy between the document and the script, and the script's tests would not cover it.
- **The host may read the whole bucket.** Simpler, but the host could read every product's files, needed or not. `"files": true` limits the right to the products that use it.
- **Old versions, or a key of its own as the backups have.** Old versions would keep a photo that the owner took down. A key of its own costs $1 a month, and the photo is on the site for anyone to see anyway.

The owner chose the bucket on 2026-12-12, as answer B in the CV's plan, agreed the whole plan on 2026-12-14, started this step on 2026-12-23, and gave this pull request its merge word the same day.
