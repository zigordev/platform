# Use platform

`platform` has two kinds of user. A product uses what this repo runs around it, and the owner operates it. This page says what each of them takes from it, and how. Each part says what exists on 2026-12-10, because the platform is still being built.

| A user takes                             | Who       | From                 | Exists today                                                                           |
| ---------------------------------------- | --------- | -------------------- | -------------------------------------------------------------------------------------- |
| The shared services on the laptop        | A product | `stack/`             | Yes, in this repo and as the package `@zigordev/stack`                                 |
| Dashboards, and the standard alerts      | A product | `observability/`     | Yes, on the laptop and in Grafana Cloud. Sixteen alerts, and one more in Grafana Cloud |
| A place to run in production             | A product | `infra/` and `host/` | Yes, the host of phase 3                                                               |
| A Kafka broker, with a user for each app | A product | `stack/`             | Yes                                                                                    |
| A private file, such as a photo          | A product | `infra/deploy`       | Yes, for a product whose entry says `"files": true`                                    |
| A runbook for every alert                | The owner | `docs/runbooks/`     | Yes, for every one                                                                     |
| A way to retire a product for good       | The owner | `docs/runbooks/`     | Yes: [Retire a product](runbooks/retire-a-product.md)                                  |

## What a product does not have to do

A product keeps a short list of promises, which the handbook calls [the contract](https://github.com/zigordev/toolkit/blob/main/docs/handbook/the-platform.md): it ships as a container, answers `GET /health`, writes its logs as JSON lines, sends its traces and metrics to the address it is given, and describes itself in its own `compose.yaml`.

Everything else comes from here, with no line of setup in the product:

| The product gets                        | Because                                                                       | Exists today                                                               |
| --------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Its address                             | The ingress reads the route from the labels in the product's own compose file | Yes                                                                        |
| Its logs, traces and metrics in Grafana | One agent collects them from every container the same way                     | Yes                                                                        |
| A place that catches its email          | The mail catcher takes whatever is sent to it on the laptop                   | Yes                                                                        |
| Its dashboards                          | Each dashboard asks the data which apps exist                                 | Yes: App for every app, and Browsers for a web app with browser monitoring |
| The standard alerts                     | Each rule covers every app at once                                            | Yes, sixteen                                                               |
| Its backups                             | The backup job finds a database by a label in the product's compose file      | Yes, every hour, and a restore test every month                            |

## Being served on the laptop

With the shared services running, an app is served when its compose file does four things.

| The app                                  | With                                                                                                            |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Joins the platform's network             | `networks: [zigordev]` on the service, and `zigordev` named as an external network                              |
| Asks for a route                         | The labels `traefik.enable: "true"`, a router rule such as ``Host(`cv.localhost`)``, and the port it listens on |
| Has a health check                       | `healthcheck`. The ingress sends no request to a container before its check passes                              |
| Sends its telemetry and its mail by name | `OTEL_EXPORTER_OTLP_ENDPOINT: http://alloy:4318`, and `mailpit` on port 1025 as its SMTP server                 |

Its log lines need nothing: the agent reads them from Docker and names them by the app's service name.

An app that runs as a process on the laptop, outside a container, as with `pnpm dev`, sends its traces and metrics to `http://127.0.0.1:4318` instead. The agent publishes that one port on the laptop itself, for HTTP only.

[The package's own page](../stack/README.md) shows a whole example, explains each service, and lists what to check when an app is not served.

## Sending and receiving events

An app sends and reads events through `@zigordev/events`, which signs in to the shared Kafka broker as the app's own user. The app's topics, its user and what it may do are lines in the list `KAFKA_SETUP` in `stack/compose.yaml`. So they arrive through a pull request to this repo, and the job `kafka-setup` adds them on every laptop and on the host. [The package's own page](../stack/README.md#the-broker) shows the lines, with an example.

| The app sets     | In a container on the laptop                                           | As a process on the laptop |
| ---------------- | ---------------------------------------------------------------------- | -------------------------- |
| `KAFKA_BROKERS`  | `kafka:9092`                                                           | `localhost:9094`           |
| `KAFKA_USERNAME` | Its own user, as the list names it                                     | The same                   |
| `KAFKA_PASSWORD` | The throwaway password that `stack/compose.local.yaml` gives that user | The same                   |

Where an app's password lives in production is decided with the first app that needs one, the notifications service.

## Keeping a file out of git

A file that must not be public, such as the owner's photo on the CV, stays out of git and out of the product's images. In production it lives in the private bucket of product files, and each deploy copies it into the folder `files` beside the product's compose files. The product binds that folder read-only in its `compose.production.yaml`, and reads the file from there:

```yaml
services:
  cv-web:
    volumes:
      - ./files:/files:ro
    environment:
      PHOTO_FILE: /files/photo.webp
```

The product's entry in `infra/products.json` says `"files": true`, which lets the host read the product's own path in the bucket. The owner uploads the file, and the product's next deploy brings it. [A product's files](cloud-first-deploy.md#a-products-files) has the commands. On the laptop there is no bucket, so the app has to work without the file, as the CV does with a neutral stand-in.

## The dashboard and the alerts

An app that sends its requests' numbers the standard way, which `@zigordev/otel` does for a TypeScript service, needs nothing more.

| The app gets                           | Where                                                                  | From when                                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A place on the App dashboard           | Grafana, folder `zigordev`, dashboard App, in the list at the top      | Its first request                                                                                |
| The alert "An app answers with errors" | Grafana, Alerting                                                      | More than 5% of its requests fail at the server for 5 minutes                                    |
| The alert "An app is slow"             | Grafana, Alerting                                                      | Its slowest 5% of requests take longer than 1 second for 10 minutes                              |
| A place on the Browsers dashboard      | Grafana, folder `zigordev`, dashboard Browsers, in the list at the top | Its first visit, once its pages send [browser monitoring](../stack/README.md#browser-monitoring) |

An app that sends and reads events through `@zigordev/events` gets two more, from the numbers that package reports, with no setup either: "Messages are stuck", when it has had messages waiting for 15 minutes and handled none, and "A message reached a dead-letter topic", when it set a message aside. The row Messages of the App dashboard shows both.

A route that waits on purpose for an outside service, such as the CV's questions to Claude, would make "An app is slow" fire for nothing. It goes in `slowByDesign` in `observability/src/dashboards.ts`, and both the alert and the App dashboard's "Response time of the slowest 5%" leave it out.

The Browsers dashboard shows what visitors' browsers send: the visits and pages opened, the browser errors, the browsers used, the app's own actions, and how fast its pages are, for three page loads in four, against Google's limits for good and poor. It opens on the last 7 days.

An app with a monthly budget reports a gauge named `<product>.<area>.budget_spent`, from 0 when nothing is spent to 1 when the budget is spent, with the attribute `budget` that names it. It gets "A budget is nearly spent", a quiet alert, once more than 80% of a budget is spent, and the App dashboard's row Budgets shows the share. The CV's Ask reports one for its Claude budget, as `cv.ask.budget_spent`.

An app that runs jobs through pg-boss gets "Jobs are waiting", when a queue has had jobs ready to start for 15 minutes. A live product gets "An app cannot be reached from outside", when its outside check has failed from every place for 5 minutes: no answer, an error, or an answer from another app.

The Platform dashboard shows the machine, the ingress, who is reporting, the backups, the Kafka broker, the notifications service's emails and pushes, and the outside checks. Five more alerts watch the platform itself: the host filling up, telemetry going silent, a backup or a restore test that is too old, and the Kafka broker not answering. Three watch what the notifications service delivers for every app: "An email failed for good", "The mail server cannot be reached" and "A push failed for good". The last never fires for a phone that went away, which the app forgets by itself. Grafana Cloud alone has one more, "A free limit is near", because it reads Grafana Cloud's own numbers.

Each alert links [its runbook](runbooks/README.md), and opens the panel that shows the problem. In production each alert reaches the owner's phone and email. Six sound even when the phone is on silent: an app that cannot be reached from outside or answers with errors, a backup that is too old, the host filling up, the Kafka broker down and telemetry gone silent. On the laptop the rules run and notify nobody.

The Measures dashboard shows the plan's nine targets for the platform, each as one number: green while it holds, and red when it does not. Two read the platform's numbers live, the age of the backups and of the restore test. The others show their last measurement under its date, or the step of the plan that will measure them. [Measure the nine targets](measures.md) says how each is measured, and how to take one again.

A panel or an alert for what only one app knows is added here too, as one entry that covers every app, the way the notifications service's are.

## Starting and stopping the shared services

In this repo, `pnpm local:up`, `pnpm local:down` and `pnpm local:reset`. [Run platform on a clean laptop](local-first-start.md) walks through the first start.

A product does not need this repo for that. It installs `@zigordev/stack` from npm as a dev dependency, and `zigordev-stack up`, `zigordev-stack down` and `zigordev-stack reset` do the same there. [The package's own page](../stack/README.md) shows how.

## Finding out how something is meant to work

| You want to know                        | Read                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------- |
| How the whole platform fits together    | [The platform](https://github.com/zigordev/toolkit/blob/main/docs/handbook/the-platform.md) |
| What runs where, and what it costs      | [What runs where](catalog.md)                                                               |
| How each target of the plan is measured | [Measure the nine targets](measures.md)                                                     |
| Which tool does which job               | [The tools](https://github.com/zigordev/toolkit/blob/main/docs/handbook/tools.md)           |
| Why something was decided here          | [The decision records](adr/README.md)                                                       |
| The rules a session works under         | `.claude/rules/core.md`, and the area rule for the files in hand                            |
