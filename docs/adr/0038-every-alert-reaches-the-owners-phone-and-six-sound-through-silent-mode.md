# 0038. Every alert reaches the owner's phone, and six sound through silent mode

- Status: accepted
- Date: 2026-12-10
- Supersedes: none. The plan chose Grafana's phone app, with email as the fallback, in November 2026, and `docs/cloud-first-deploy.md` left it for phase 7

## Context

Until this record, Grafana Cloud sent every alert to one contact point, `email`, which mails the zigordev inbox in `/platform/ALERT_EMAIL`. Nobody watches that inbox at night, and it is not the owner's personal one. On 2026-12-04 the host's data disk filled. "A backup is too old" fired at 12:23 UTC and kept firing until 05:19 UTC the next day, and the outside check of notifications failed 215 of its 229 runs between 11:00 and 04:50 UTC. Both reached only that inbox, and nobody saw them for about 17 hours. On 2026-12-10 the Measures dashboard still showed it: the worst data loss of the last 7 days was 19.0 hours.

A company pages the person on call through a paging service, with schedules, and calls a second person when the first does not answer. Grafana IRM is Grafana Cloud's paging service, and toolkit's list of tools already names it, to send a firing alert to the owner's phone first and to email second. It runs on the stack. Its free plan stays free for up to 3 people paged each month. The first paid step, Pro, costs $19 a month with 3 such people, then from $20 a month for each more (Grafana's pricing page, read 2026-12-10). Grafana's pages state no limit on pushes. Its phone app, now named "Grafana", shows a normal push, or an important push that sounds even on silent or with Do Not Disturb on: on an iPhone through Apple's Critical Alerts, on Android through a channel allowed to override Do Not Disturb (Grafana's IRM docs, read 2026-12-10).

On 2026-12-10 the owner chose "6 wake me, 9 quiet" over the two other options below.

## Decision

- Every alert of Grafana Cloud reaches the owner's phone through IRM, and the owner's email at the same time, straight from Grafana, so the email still arrives when IRM or the phone fails.
- Six alerts sound through silent mode: "An app cannot be reached from outside", "An app answers with errors", "A backup is too old", "The host is filling up", "The Kafka broker is down" and "Telemetry went silent". The other nine arrive as quiet pushes.
- The rule says which. `wakes: true` in `observability/src/alerts.ts` gives it the label `severity` with the value `critical`, and `wakes: false` gives it `warning`. A test holds the six.
- `infra/grafana` routes it. The notification policy sends `critical` to the contact point `wake`, and every other alert to `quiet`. Each contact point hands the alert to its own IRM integration and mails `/platform/ALERT_EMAIL`. Each integration's escalation chain notifies the IRM user `zigordev` at once, with an important notification for `wake` only. With one owner there is no schedule and no second person.
- The owner's notification rules in IRM, which turn a notification into a push, are the owner's own setting, made in the phone app. The provider can change them only with an OnCall API token, a secret the code does not have.

## Consequences

- An outage like the one of 2026-12-04 wakes the owner within minutes, instead of waiting in an inbox.
- A slow app, a failed email or a message set aside shows on the phone without waking anyone.
- Each phone has to be connected once, and the owner's notification rules set. [Phone alerts](../runbooks/phone-alerts.md) says how, and how to test it.
- Every alert still arrives by email, so the inbox keeps a record of each.
- A new alert has to say whether it wakes the owner, because `wakes` has no default.
- The contact point `email` stays until a second pull request removes it. In one apply OpenTofu would delete it before it repoints the policy, and Grafana refuses to delete a contact point that a policy still uses.
- `grafana_contact_point` is deprecated in provider 4.57.0, in favour of `grafana_apps_notifications_receiver_v1beta1`, because Grafana 14 removes the API it uses. Moving to it is a change of its own.

## Alternatives considered

- **Every alert wakes the owner.** The simplest, with one path in Grafana, and nothing is missed. But one bounced email or one message set aside would wake the owner at night for something that can wait until the morning.
- **Only the six urgent alerts reach the phone, and the nine others only by email.** The quietest phone. But those nine would stay in the zigordev inbox, where the alerts of 2026-12-04 went unseen.
- **Email only, as before.** Free and already in place, but it wakes nobody, as 2026-12-04 showed.
