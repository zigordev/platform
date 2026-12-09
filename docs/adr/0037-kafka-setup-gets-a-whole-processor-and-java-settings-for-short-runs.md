# 0037. kafka-setup gets a whole processor and Java settings for short runs

- Status: accepted
- Date: 2026-12-09
- Supersedes: none

## Context

The job `kafka-setup` of [record 0027](0027-the-broker-formats-its-own-storage-and-one-list-holds-its-topics-users-and-rules.md) reads the list `KAFKA_SETUP` and runs one of Kafka's command-line tools for each line, after one run that checks the broker. Each run starts Java anew. On 2026-12-09 the list held 19 lines, so the job started Java 20 times. It had half a processor, `cpus: 0.5`, and the settings that Kafka's image gives its tools: the G1 garbage collector and both of Java's compilers, which suit a program that runs for days.

Grafana's logs hold 14 runs of the job on the host between 2026-12-07 and 2026-12-09. Each took 171 to 182 seconds, 8.5 to 9.1 seconds a line. The runs after the host moved to unlimited credits at 15:35 UTC on 2026-12-09, [record 0035](0035-the-host-runs-with-unlimited-cpu-credits.md), were no faster, so the half processor held the job back, not the credits.

Those 3 minutes count in three places:

- Every deploy of the shared services takes 3 minutes longer. The products keep running meanwhile.
- After a rebuild that needs no restart, the products wait for the shared services, and so for the job. After a rebuild that needs a restart, they do not, since [record 0036](0036-a-first-boot-that-needs-a-restart-brings-the-deploys-back-after-it.md).
- Every `zigordev-stack up` on a laptop, in every repo, runs the job, with 5 more lines there.

The list grows. Each app that sends email adds 10 lines, about 90 seconds. The command of a deploy may run 900 seconds, as `infra/deploy` sets it, so at about 9 such apps a deploy of the shared services would fail. On 2026-12-09 there were 2.

A trial on the laptop on 2026-12-09, in throwaway containers, timed one `kafka-topics.sh --create` against a broker:

| Job's limit    | Kafka's settings | `-XX:TieredStopAtLevel=1 -XX:+UseSerialGC` |
| -------------- | ---------------- | ------------------------------------------ |
| Half processor | 2.9 s            | 1.5 s                                      |
| One processor  | 1.3 s            | 1.0 s                                      |
| Two processors | 0.9 s            | 0.8 s                                      |

`-XX:TieredStopAtLevel=1` keeps only Java's quick compiler, and `-XX:+UseSerialGC` takes the simplest garbage collector. Both are standard settings of the JVM, which Kafka's tools read from `KAFKA_JVM_PERFORMANCE_OPTS`.

On 2026-12-09 the owner chose this option, "A, more processor", over the three below.

## Decision

- `kafka-setup` has `cpus: 1` and `KAFKA_JVM_PERFORMANCE_OPTS: -XX:TieredStopAtLevel=1 -XX:+UseSerialGC` in `stack/compose.yaml`, on the laptop and on the host. `stack/src/compose.test.ts` holds both.
- Only the job gets those settings. The broker keeps Kafka's own.
- The job still starts Java once for each line.

## Consequences

- A start should take about a third of its time, about 3 seconds a line on the host instead of 9, so about 1 minute in a deploy instead of 3. The first deploy after the change measures it.
- The job uses less processor time in total, only sooner: on the laptop 1.0 processor-second a start instead of about 1.45. So the unlimited credits bill nothing new.
- During that minute the job may take one of the host's two processors. The products and the broker keep the other.
- Each new app that sends email adds about 30 seconds instead of 90, so a deploy reaches its 900 seconds past 25 apps instead of at about 9.
- Laptops get the change with the next version of `@zigordev/stack`: about 25 seconds for the job instead of about a minute.
- When there are many apps, the second option below is the next step.

## Alternatives considered

- **One program that applies the whole list over one connection**, the way a large company does it. Strimzi's operators on Kubernetes (free, Apache-2.0 licence) and the Kafka provider for OpenTofu and Terraform (free, MIT licence, version 0.13.2, with topics, rules and SCRAM users) compare the list with the broker and change only what differs. There is no Kubernetes here, and the pipeline cannot reach the broker. A program of our own would need an image of our own, because Kafka's image carries a Java runtime without a compiler: Temurin 25's JRE on Alpine.
- **This change, and running only what is missing.** The job would read the broker's topics and rules once, run only the missing lines, and set every user's password each time, so that a new password still arrives. About 4 starts, about 12 seconds a deploy. It costs about 30 more lines of script that read the output of Kafka's lists, and a Kafka update that changes that output would make the job add every rule again: harmless, but slow again. It pays only once there are many apps.
- **Keep it as it was.** No work, but 3 minutes a deploy, 90 seconds more for each app, and a failed deploy at about 9 apps.
- **Two processors.** 0.9 seconds a start instead of 1.0 on the laptop, but the job could take the whole host during a deploy.
