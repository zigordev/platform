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

Do this once for each phone. One person can connect up to 10.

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
5. In the app, resolve both new alert groups. A test alert never resolves by itself.
6. Add a line to "Last runs" below: the date, the phone, and how long each push took.

To check the routing itself, Alerting's page of notification policies shows where a label leads: `severity` `critical` to `wake`, and every other alert to `quiet`.

## When a push does not arrive

1. Did the email arrive? If not, the alert never left Grafana. Open Alerting, then Contact points: `wake` and `quiet` each show their last delivery, with its error.
2. Did IRM get it? Open IRM, then Alert groups. A group from "Alerts that wake the owner" or "Quiet alerts" should be there. If it is not, the contact point could not reach IRM, and its last delivery says why.
3. Did IRM notify you? Open the alert group: its timeline lists each notification IRM sent, and why one failed. A missing notification rule means step 5 of "Connect a phone" was skipped.
4. Did the phone get it? In the app, check that the stack is still connected, and in the phone's settings that the app may notify, with Critical Alerts on an iPhone. Connecting the app again with a new QR code renews the link.
5. Every alert also arrives by email, so nothing is lost while the phone is fixed.

## Last runs

| Date    | Phone | Loud push | Quiet push | Notes                                     |
| ------- | ----- | --------- | ---------- | ----------------------------------------- |
| Not yet |       |           |            | Waits for the first phone to be connected |
