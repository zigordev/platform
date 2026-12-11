# Phone alerts

Every alert of Grafana Cloud reaches the owner's phone through Grafana IRM, Grafana Cloud's paging service, and the owner's email at the same time. Six alerts sound even when the phone is on silent or Do Not Disturb is on: "An app cannot be reached from outside", "An app answers with errors", "A backup is too old", "The host is filling up", "The Kafka broker is down" and "Telemetry went silent". The other nine arrive as quiet pushes, like any other notification. [Record 0038](../adr/0038-every-alert-reaches-the-owners-phone-and-six-sound-through-silent-mode.md) says why.

## How an alert reaches the phone

1. A rule fires in Grafana Cloud. Its label `severity` is `critical` for the six loud alerts and `warning` for the others. The field `wakes` in `observability/src/alerts.ts` sets it.
2. The notification policy sends `critical` to the contact point `wake`, and every other alert to the contact point `quiet`.
3. Each contact point mails the address in `/platform/ALERT_EMAIL`, and hands the alert to its own IRM integration: "Alerts that wake the owner" or "Quiet alerts".
4. Each integration's escalation chain notifies the IRM user `zigordev` at once: with an important notification for `wake`, and a normal one for `quiet`.
5. The owner's notification rules in IRM turn a normal notification into a push, "Mobile push", and an important one into a push that sounds through silent mode, "Mobile push important".

`infra/grafana` holds steps 2 to 4 as code. Step 5 is the owner's own setting, because the code could change it only with one more secret, an OnCall API token.

## Connect a phone

Do this once. IRM on this stack keeps one phone for each person: connecting another phone signs the first one out.

1. Install Grafana's phone app, named "Grafana", from the App Store or Google Play. It was named "Grafana IRM" before, and "Grafana OnCall" before that.
2. In Grafana Cloud, in a browser, click your picture at the top right, then "Profile", then the tab "Mobile App". It shows a QR code.
3. In the app, tap "Scan QR code", point the camera at the code, and tap "Sign in" when the app names the stack.
4. Allow the app's notifications. On an iPhone, also allow "Critical Alerts", which play at full volume on silent and with Do Not Disturb on. On Android, let the app's channel for important notifications override Do Not Disturb.
5. Set your notification rules, in the app under Settings, Notifications, Notification rules, or in Grafana Cloud under Profile, tab "IRM", "Notification rules":
   - Default notification rules: "Mobile push".
   - Important notification rules: "Mobile push important".

Without step 5, IRM only mails the email address of the Grafana account, and the phone stays silent.

## Test it

This is the drill of step 7.1. Run it after connecting a phone, and after a change to the alerting of `infra/grafana`. It takes about 5 minutes.

1. Put the phone on silent.
2. In Grafana Cloud, open Alerting, then Contact points, and click "View" beside `wake`. The page cannot change it, because the code made it, but each of its two integrations, the IRM one and the email one, has a button "Test". Press it for each, then "Send test notification".
3. Within a minute the phone sounds, although it is on silent, and an email about a test alert reaches the zigordev inbox.
4. Do the same for `quiet`. The phone shows a push without a sound, and a second email arrives.
5. Resolve both new alert groups, in the app or in Grafana Cloud under IRM, then Alert groups, where each group's button "Firing" opens a menu with "Resolve". A test alert never resolves by itself.
6. Add a line to "Last runs" below: the date, the phone, and how long IRM took to send each push. Each alert group's timeline shows when it sent it.

Use the contact points' "Test", not IRM's "Send demo alert" on an integration's page. The demo alert skips Grafana's routing, so it proves less, and it pages the owner with a made-up alert about a server that looks real.

To check the routing itself, Alerting's page of notification policies shows where a label leads: `severity` `critical` to `wake`, and every other alert to `quiet`.

## When a push does not arrive

1. Did the email arrive? If not, the alert never left Grafana. Open Alerting, then Contact points: `wake` and `quiet` each show their last delivery, with its error.
2. Did IRM get it? Open IRM, then Alert groups. A group from "Alerts that wake the owner" or "Quiet alerts" should be there. If it is not, the contact point could not reach IRM, and its last delivery says why.
3. Did IRM notify you? Open the alert group: its timeline lists each notification IRM sent, and why one failed. A missing notification rule means step 5 of "Connect a phone" was skipped.
4. Did the phone get it? In the app, check that the stack is still connected, and in the phone's settings that the app may notify, with Critical Alerts on an iPhone. Connecting the app again with a new QR code renews the link.
5. Every alert also arrives by email, so nothing is lost while the phone is fixed.

## When the apply fails on IRM

An apply that creates an IRM integration or escalation chain can fail with `400 ... already exists`, although IRM made the object. The provider's IRM client sends a create again after a server error or a dropped connection, and IRM allows each name of an integration or a chain only once. OpenTofu then has no record of the object, so a plain re-run fails the same way. It happened in the first apply of these alerts, on 2026-12-11. An escalation has no name, so a create sent twice would leave a second step in its chain without an error: each alert then notifies the owner twice, and the chain's page in IRM shows the extra step.

1. In Grafana Cloud, open IRM, then Integrations, and open the integration that the error names. It must hold no alert groups, and no contact point may point at it yet: the contact points come after it in the apply.
2. With the owner's yes, delete it in IRM.
3. With the owner's yes, re-run the failed jobs of the pipeline run, with `gh run rerun <run id> --failed --repo zigordev/platform`. The apply then makes the integration again, and the owner approves it like any apply.

Never adopt the leftover with an import block. OpenTofu prints every attribute of an imported object, and an integration's link would reach the public pipeline log. Anyone holding that link can send an alert that sounds through the owner's silent mode.

## Last runs

| Date       | Phone  | Loud push                                     | Quiet push                                          | Notes                                                                                                   |
| ---------- | ------ | --------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 2026-12-11 | iPhone | Sounded on silent. IRM sent it 3 s after Test | Arrived without a sound. IRM sent it 3 s after Test | Both test emails sent. Both alert groups resolved. The first apply failed on IRM, see the section above |
