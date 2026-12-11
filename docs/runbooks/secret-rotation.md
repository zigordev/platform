# Secret rotation

Rotating a secret means replacing it with a new value and making the old one useless. It follows a leak, or any moment when someone may have seen the value. This page says how, and what the drill of 2026-12-11 measured on notifications' mail password.

## Two kinds of secret

Every secret lives in Parameter Store.

- **Secrets the code makes.** A pull request that raises a number replaces them, and the apply stores the new values under the same names:
  - notifications' mail password, with `local.smtp.rotation` in `infra/email/locals.tf`, as record 0030 says;
  - Grafana's four tokens, with `local.rotation` in `infra/grafana-cloud/locals.tf`, as record 0016 says.
- **Secrets the owner stores.** Every other one, such as the Cloudflare tokens, the Grafana Cloud token and the GitHub App's key. The owner makes a new value at its service and stores it under the same name. [Looking after it](../cloud-first-deploy.md#looking-after-it), in the deploy guide, has a row for each.

A running container keeps the values it read when it started. So after a secret changes, every service that reads it deploys again. The host's deploy reads each secret from Parameter Store again, even when it deploys the commit that already runs, so running the last deploy again is enough.

## Rotate notifications' mail password

1. Open a pull request that raises `local.smtp.rotation` by one, together with the test in `infra/email/tests/email.tftest.hcl` that pins it. Its plan shows `email: changes`, and no changes in any other stack.
2. Merge it with the owner's word. The run on `main` then waits on "Infrastructure apply". Before approving, the owner reads the email stack's plan in the summary of "Infrastructure plan": `1 to add, 3 to change, 1 to destroy`. The new key is the one added. The two stored values and the generation number are the three changed. The old key is the one destroyed.
3. The owner approves. The apply makes the new key, stores its id and its SMTP password in `/notifications/NOTIFICATIONS_API_SMTP_USER` and `/notifications/NOTIFICATIONS_API_SMTP_PASSWORD`, and then deletes the old key. Notifications still holds the old password, so its mail fails from here.
4. As soon as the apply's job is green, run notifications' last deploy job again, with the owner's yes:

   ```bash
   gh run list --repo zigordev/notifications --branch main --workflow ci.yml --limit 1
   gh run view <run id> --repo zigordev/notifications --json jobs --jq '.jobs[] | select(.name == "Deploy / Deploy") | .databaseId'
   gh run rerun <run id> --repo zigordev/notifications --job <job id>
   ```

   The host deploys the same commit again, and the new container reads the new password. No image is built, so the re-run needs neither the build nor Sigstore.

5. Check that `https://notifications.zigordev.com/health` answers `ok`, with `components.provider.status` at `up`. In Grafana's Explore, `{service_name="notifications-api"} |= "provider."` shows `provider.recovered`.

## What to expect

- Until the new container runs, `/health` answers `200` with `status` at `degraded` and the mail check at `down`. No request fails.
- For a few minutes after the old key is deleted, SES still accepts it at random. The mail check turns `up` and `down` again, and each change logs `provider.recovered`, or `provider.unavailable` with `535` and `EAUTH`.
- The email worker pauses while the mail check is `down`. Requested emails wait in the queue, and go out once the new container's check passes. A send that SES refuses with `535` is tried again, and never counts as failed for good.
- "The mail server cannot be reached" turns Pending after about 2.5 minutes of failed checks, and fires 10 minutes later as a quiet push. So the re-run has to follow the apply within about 12 minutes, or the owner gets that push. On 2026-12-11 the re-run took 42 seconds to a new container with working mail.

## Why one step

On 2026-12-11, after the drill, the owner chose to keep this way: one pull request, then the re-run. Mail pauses for about a minute when the re-run follows at once, and no email is lost, while the old key stops working at once, which matters most after a leak. Three other ways were turned down:

- Two steps: a second key, a deploy, then the old key's removal. Mail would not pause, but it takes two pull requests, and a leaked key stays alive in between.
- Platform's pipeline starts notifications' deploy by itself. That needs a new permission across repos, and the pause stays.
- AWS Secrets Manager, with two users that take turns, the way an enterprise rotates. It costs $0.40 a secret a month and $0.05 per 10,000 calls, on AWS's page of 2026-12-11.

## Test it

This is the drill of step 7.1. It takes about 20 minutes, and needs three words from the owner: the merge, the approval of the apply, and the re-run.

1. Check that notifications' last run on `main` is green, so that its deploy job can run again.
2. Start a probe on the laptop. It asks `/health` once a second for an hour, and writes the time, the answer's code, `status`, `version` and the mail check:

   ```bash
   for i in $(seq 3600); do
     rm -f answer.json
     code="$(curl --silent --max-time 5 --output answer.json --write-out '%{http_code}' https://notifications.zigordev.com/health)"
     echo "$(date -u +%T) $code $(jq -r '.status + " " + .version[0:7] + " " + .components.provider.status' answer.json 2>/dev/null)"
     sleep 1
   done > probe.txt
   ```

3. Follow the five steps above. The apply's log has the moment the email stack was done: `Apply complete! Resources: 1 added, 3 changed, 1 destroyed.`
4. Stop the probe. `grep -c -v ' 200 ' probe.txt` counts the answers that failed, `grep -c ' down$' probe.txt` the ones with the mail check down, and `awk '$5 != last { print; last = $5 }' probe.txt` shows when the mail check changed. In Grafana Cloud, Alerting's History shows whether "The mail server cannot be reached" went past Pending, and its tab Notifications whether anything went to `wake` or `quiet`.
5. Add a line to "Last runs" below.

## Last runs

| Date       | Secret                                                                                                                 | Mail failed                                                                                                                             | Failed requests                                                                    | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-11 | notifications' mail password, from generation 1 to 2, in [platform#145](https://github.com/zigordev/platform/pull/145) | 6 min 23 s, from the first refused sign-in at 12:15:44 UTC to the new container's first check at 12:22:07. Mail stayed up from 12:22:36 | None of 3,504 answers from 11:15 to 12:24 UTC. 283 of them had the mail check down | The apply was done 13 s before the first refused sign-in. SES accepted the deleted key twice more, until 12:19:15. The re-run started 5 min 54 s after the apply, because the signal that the apply was done reached the session late; the redeploy then took 42 s to working mail. "The mail server cannot be reached" was Pending from 12:18:10 to 12:23:10 and never fired. No alert reached `wake` or `quiet`. No email was requested in the gap, so the queue's wait was not tried |
