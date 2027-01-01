# What runs where

Every piece of the platform on one page: where it runs, what it does, how to reach it, and what it costs. It describes 2026-12-10. A test in `test/catalog.test.ts` fails when a shared service, a product, a unit of the host or a stack in `infra/` is missing here, so a new piece comes with its line.

## The places

| Place         | What it is                                                                                                                           | Changed by                                                             | Costs                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| The laptop    | Each developer's Mac, with Docker                                                                                                    | `pnpm local:up` here, or `zigordev-stack up` in a product              | Nothing                                                                              |
| The host      | One server in AWS, a t4g.medium with 2 processors and 4 GB of memory, on Ubuntu 26.04 in eu-west-1, Ireland. No inbound port is open | `infra/host`, through the pipeline, after the owner approves the apply | About $34 a month: the server $26.86, its public address $3.65, its disks $3.52      |
| AWS           | The account around the host: the backups, the secrets, the email, the deploy commands and GitHub's sign-in                           | The stacks in `infra/`, through the pipeline                           | About $3 a month more: 2 keys $2, the snapshots under $0.50, storage and email cents |
| Cloudflare    | The domain `zigordev.com`, its records, and the tunnel that brings each request to the host                                          | `infra/cloudflare`                                                     | Nothing, on the free plan                                                            |
| Grafana Cloud | The stores of metrics, logs and traces, the dashboards, the alerts, the outside checks, and IRM, which pages the owner's phone       | `infra/grafana-cloud`, `infra/grafana` and `observability/`            | Nothing, on the free tier. The dashboard Free limits shows how much of it is in use  |
| GitHub        | The repos, the pipelines, the images and the repos' settings                                                                         | `infra/github`, and the bootstrap for the environment `infrastructure` | Nothing, for public repos                                                            |
| npm           | The public packages `@zigordev/*`                                                                                                    | toolkit's release, and this repo's for `@zigordev/stack`               | Nothing                                                                              |

So production costs about $37 to $38 a month, all of it in AWS. The prices are AWS's own for eu-west-1, read on 2026-11-26. The dashboard Measures shows the last month's bill against the budget of $45.

## On the laptop

`pnpm local:up` here, or `zigordev-stack up` in a product, starts them in the Docker project `platform`. [The package's own page](../stack/README.md) says what each one does.

| Piece                       | What it is                                                 | Reached at                                                                           |
| --------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `traefik`                   | The ingress                                                | Port 80, and its own pages at `http://traefik.localhost`                             |
| `docker-proxy`              | The filtered door to Docker                                | Nowhere: only the ingress and the agent use it                                       |
| `alloy`                     | The telemetry agent                                        | `http://127.0.0.1:4318` for an app outside a container, and `http://alloy.localhost` |
| `logs-heartbeat`            | A line a minute in its own log, which an alert waits for   | Nowhere                                                                              |
| `kafka`                     | The broker                                                 | `kafka:9092` in a container, `localhost:9094` from the laptop                        |
| `kafka-setup`               | A job that adds Kafka's topics, users and rules, and ends  | Nowhere                                                                              |
| `lgtm`                      | The local Grafana, with its stores                         | `http://grafana.localhost`                                                           |
| `mailpit`                   | The mail catcher                                           | `http://mail.localhost`, and port 1025 for an app's email                            |
| `gcx`                       | A job that pushes the dashboards and alert rules, and ends | Nowhere                                                                              |
| `notifications-api`         | The notifications service, from its tag `main`             | Through Kafka                                                                        |
| `notifications-api-migrate` | A job that sets up its database, and ends                  | Nowhere                                                                              |
| `notifications-postgres`    | Its database                                               | Nowhere: it has a network of its own                                                 |

## On the host

### The shared services

The deploy target `platform` runs `stack/compose.yaml` with `stack/compose.production.yaml` on every merge to `main` here.

| Piece            | What it is                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------- |
| `traefik`        | The ingress. It receives each request from the tunnel's connector                                             |
| `docker-proxy`   | The filtered door to Docker                                                                                   |
| `alloy`          | The telemetry agent. It sends everything to Grafana Cloud                                                     |
| `logs-heartbeat` | A line a minute in its own log. "Container logs stopped" fires when none reaches Grafana Cloud for 10 minutes |
| `kafka`          | The broker                                                                                                    |
| `kafka-setup`    | The job that adds Kafka's topics, users and rules, in every deploy                                            |
| `cloudflared`    | The tunnel's connector. It opens the tunnel from inside, so no port is open                                   |

### The products

Each product deploys itself on every merge to its own `main`, as the deploy target of its name in `infra/products.json`. [A new product](cloud-first-deploy.md#a-new-product) says how one joins.

| Product         | Containers                                                                         | Reached at                                                                |
| --------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `notifications` | `notifications-api`, the job `notifications-api-migrate`, `notifications-postgres` | `https://notifications.zigordev.com`, only for `/health` and its API docs |
| `cv`            | `cv-web`, `cv-api`, the job `cv-api-migrate`, `cv-postgres`                        | `https://cv.zigordev.com`                                                 |
| `gpool`         | `gpool-web`, `gpool-api`, the job `gpool-api-migrate`, `gpool-postgres`            | `https://gpool.zigordev.com`, from its first deploy on                    |
| `kini`          | `kini-web`, `kini-api`, the job `kini-api-migrate`, `kini-postgres`                | `https://kini.zigordev.com`, from its first deploy on                     |

The shared services may use 1,616 MiB and the products 2,048 MiB, of the 3,823 MiB that the host has, so 159 MiB are free. These are the memory limits of the containers that stay up, and with the template's limits a product takes 896 MiB. So `kini` has no place on the host yet: its entry names no deploy target, and these numbers leave it out. On 2027-01-01 the owner chose to give it one shortly before it goes live, in a change of its own, with a bigger host or smaller limits. A new product has to fit, as [record 0044](adr/0044-the-memory-limits-of-everything-on-the-host-fit-its-memory.md) says, and a test holds these numbers.

### The host's own jobs

The host's units come from `host/root`, at its first boot.

| Unit                              | What it does                                                                                   | When                                                           |
| --------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `platform-backup.timer`           | Starts `platform-backup.service`, which dumps every product's database to S3                   | Every hour at minute 17, UTC                                   |
| `platform-restore-test.timer`     | Starts `platform-restore-test.service`, which restores each newest dump and compares its rows  | The 1st of each month at 04:00 UTC, and 1 hour after each boot |
| `platform-container-memory.timer` | Starts `platform-container-memory.service`, which writes each container's memory for the agent | Every minute                                                   |
| `platform-docker-cleanup.timer`   | Starts `platform-docker-cleanup.service`, which removes stopped containers and old images      | Every day at 04:30 UTC                                         |
| `platform-redeploy.service`       | Brings back every recorded deploy that the host does not run                                   | At each boot                                                   |
| `platform-data-disk.service`      | Waits for the data disk, and gives it a file system when it is new                             | At each boot                                                   |
| `srv-data.mount`                  | Mounts the data disk at `/srv/data`                                                            | At each boot                                                   |
| `var-lib-docker-volumes.mount`    | Keeps Docker's volumes on the data disk                                                        | At each boot                                                   |
| `var-lib-containerd.mount`        | Keeps containerd's store of images on the data disk                                            | At each boot                                                   |
| `docker.service.d`                | Docker's settings                                                                              | Always                                                         |
| `containerd.service.d`            | containerd's settings                                                                          | Always                                                         |

Ubuntu's automatic updates run every day, and restart the host at 03:00 UTC when an update needs it. Systems Manager runs `platform-host-repair-first-boot` every 30 minutes, which restarts a first boot that missed its setup, at most 3 times.

## In AWS

Everything is in eu-west-1, but the cost check, which AWS keeps in us-east-1.

| Stack                 | What it holds                                                                                                                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `infra/bootstrap`     | OpenTofu's state bucket and its key, GitHub's sign-in, the roles that plan and apply, the budget alarm at $45 a month, the cost check at $5 a day, and GitHub's environment `infrastructure` |
| `infra/host`          | The host's own network with no inbound rule, the server, its role, its system disk of 20 GB, its data disk of 20 GB that code never destroys, and the repair of a first boot                 |
| `infra/deploy`        | One command and one role for each deploy target, the host's right to read each target's secrets and to write its deploy record, and the private bucket of product files, such as a photo     |
| `infra/backups`       | The bucket for the dumps, with its own key, every dump locked for 30 days and deleted after 30, and a snapshot of the data disk every day at 01:00 UTC, 7 of them kept                       |
| `infra/email`         | Amazon SES's identity `zigordev.com`, signed with DKIM, and the notifications service's mail user and password                                                                               |
| `infra/grafana-cloud` | Grafana Cloud's tokens, which it stores in Parameter Store                                                                                                                                   |
| `infra/grafana`       | What lives inside the Grafana stack. It is listed under Grafana Cloud                                                                                                                        |
| `infra/cloudflare`    | What lives in Cloudflare. It is listed under Cloudflare                                                                                                                                      |
| `infra/github`        | GitHub's settings of every repo. It is listed under GitHub                                                                                                                                   |

## In Cloudflare

| Piece                   | What it does                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| The zone `zigordev.com` | Its HTTPS settings, and the mail policy SPF and DMARC                                      |
| One record per product  | Sends `<product>.zigordev.com` to the tunnel                                               |
| The tunnel              | Its one route sends every request to Traefik on the host                                   |
| Three DKIM records      | Let mail servers check that SES's mail comes from `zigordev.com`. `infra/email` makes them |

The domain's registration is not in the code.

## In Grafana Cloud

| Piece                         | What it does                                                                                                   | Made by          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------- |
| The stores                    | Metrics, logs and traces, which the agent on the host sends                                                    | Grafana Cloud    |
| The data sources              | `prometheus`, `loki` and `tempo`, which the dashboards and alerts read                                         | `infra/grafana`  |
| The dashboards                | App, Platform, Measures and Browsers, which every Grafana gets, and Free limits, which only Grafana Cloud gets | `observability/` |
| The alert rules               | Sixteen that every Grafana gets, and "A free limit is near", which only Grafana Cloud gets                     | `observability/` |
| The contact points and policy | Send every alert to the owner's phone through IRM, loud or quiet by its `severity`, and by email               | `infra/grafana`  |
| IRM's integrations            | Turn each alert into a push to the owner's phone, an important one from `wake`                                 | `infra/grafana`  |
| The outside checks            | Ask each live product's `/health` every 5 minutes from Frankfurt and London, and expect its own app            | `infra/grafana`  |

## In GitHub

| Piece                              | What it does                                                                                                      |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| The repos                          | `toolkit`, `platform`, `notifications`, `cv`, `gpool` and `kini`, all public                                      |
| The ruleset on `main`, and merging | Nothing reaches `main` but a squashed pull request whose `check` passed                                           |
| The environments                   | `production` in each deploy target's repo, `release` for npm, and `infrastructure` here, where the owner approves |
| The pipeline                       | toolkit's workflows, which each repo calls: the check, the images, the deploy and the release                     |
| The drift check                    | Compares every stack with its code, every Monday at 06:17 UTC                                                     |
| The images                         | Each product's images in GitHub's registry, `ghcr.io/zigordev`                                                    |
| Renovate                           | Opens the updates of every dependency                                                                             |
| The GitHub App of record 0008      | The sign-in that `infra/github` uses                                                                              |

## The keys, and where they live

Every secret lives in Parameter Store, and nothing else holds a copy. No value is written here.

| Key                                                                                                                             | Made by               | Used by                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------- |
| `/platform/GRAFANA_CLOUD_TOKEN`                                                                                                 | The owner             | `infra/grafana-cloud`, to make Grafana's other tokens                                       |
| `/platform/GRAFANA_STACK_TOKEN`, `GRAFANA_ALLOY_TOKEN`, `GRAFANA_READ_TOKEN`, `GRAFANA_CHECKS_TOKEN`, and the stack's addresses | `infra/grafana-cloud` | The pipeline's push and `infra/grafana`, the agent, the data sources and the outside checks |
| `/platform/CLOUDFLARE_API_TOKEN`                                                                                                | The owner             | `infra/cloudflare`                                                                          |
| `/platform/CLOUDFLARE_TUNNEL_TOKEN`                                                                                             | The owner             | `cloudflared` on the host                                                                   |
| `/platform/GITHUB_APP_PRIVATE_KEY`                                                                                              | The owner             | `infra/github`                                                                              |
| `/platform/ALERT_EMAIL`                                                                                                         | The owner             | `infra/grafana`'s contact points                                                            |
| `/platform/KAFKA_ADMIN_PASSWORD`, `/platform/KAFKA_SETUP_PASSWORD`                                                              | The owner             | The broker and its job on the host                                                          |
| `/<product>/KAFKA_PASSWORD`                                                                                                     | The owner             | The product, and the broker's job that makes its user                                       |
| `/notifications/NOTIFICATIONS_API_SMTP_USER`, `/notifications/NOTIFICATIONS_API_SMTP_PASSWORD`                                  | `infra/email`         | The notifications service, to send through SES                                              |
| `/notifications/NOTIFICATIONS_API_FCM_KEY_<APP>`                                                                                | The owner             | The notifications service, to send an app's push                                            |
| `/platform/deploy/<target>`                                                                                                     | The host              | Each deploy, to know the version before                                                     |
| `AWS_ACCOUNT_ID`, a secret in GitHub of this repo and of each product's                                                         | The owner             | The pipeline, to name the roles it signs in to                                              |
