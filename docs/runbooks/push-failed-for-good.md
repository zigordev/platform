# A push failed for good

## What it means

The notifications service gave up on a push that an app asked it to send to a phone. The alert names the app that asked and the reason. The phone will not show the push, and nothing tries it again by itself.

The app has already been told: it got the outcome `push.failed`, with one of these reasons.

| Reason                | What happened                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `rejected`            | FCM, Google's push service, or Google's sign-in refused the push for good, such as a token of another Firebase project |
| `not_configured`      | The service has no key to send for the app, or the phone is an iPhone, which needs APNs, Apple's push service          |
| `attempts_exhausted`  | FCM answered "later" five times in a row, with 429 or an error from 500 to 599                                         |
| `retry_limit_reached` | The delivery itself kept failing, for example because the service's database did not answer, until 20 tries ran out    |

Two reasons never fire this alert: `unregistered` and `invalid_token` mean that the phone went away, so the app forgets it, as notifications' user manual says. They are on the alert's panel too.

## How to check

1. Open the alert's panel, "Pushes that ended, by app and outcome", on the Platform dashboard, in the row Push. It shows which app, which reason, and since when.
2. Find the push: in Grafana's Explore, pick Loki and run `{service_name="notifications-api"} | json | event=~"push.dead_lettered|push.not_configured"`. Each line names the push's id, the app and the reason. A push the service had no key for logs `push.not_configured`, with the phone's platform, and the other three reasons log `push.dead_lettered`.
3. For `rejected` and `attempts_exhausted`, read FCM's answers. Each try that FCM answered "later" logs `push.retry_scheduled` with its status and error code. Every answer is in the service's database, in the table `push_attempts`. Open a shell on the host, as `docs/cloud-first-deploy.md` says under "How to open a shell", and run:

   ```bash
   sudo docker exec --user postgres notifications-notifications-postgres-1 psql --dbname notifications_api -c "select outcome, status_code, error_code, detail, created_at from push_attempts where push_id = '<id>' order by created_at"
   ```

   Keep what it shows out of issues, pull requests and chats.

4. For `retry_limit_reached`, read the errors of the delivery: `{service_name="notifications-api"} | json | event="push.delivery_failed"`.

## How to fix

| What you found                                                | What to do                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `not_configured` for an Android phone, in production          | The app has no key. The owner makes a key of the product's Firebase project and stores it as `/notifications/NOTIFICATIONS_API_FCM_KEY_<APP>`, and a pull request in `notifications` names it, as notifications' user manual says under "Send a push". The deploy reads it |
| `not_configured` on the laptop                                | The test project's key is missing. It goes in `~/.config/zigordev/firebase/zigordev-test.service-account.json`, with mode 600, and `zigordev-stack up` passes it on                                                                                                        |
| `not_configured` for an iPhone                                | The service sends through FCM only, which reaches Android. iPhones get pushes once the service learns APNs, with the first iPhone product                                                                                                                                  |
| `rejected` with `SENDER_ID_MISMATCH`                          | The phone's token belongs to another Firebase project than the key. The app was built with another project's `google-services.json`: build it with its own product's file                                                                                                  |
| `rejected` with `PERMISSION_DENIED`, or from Google's sign-in | The key no longer works: its service account lost the role "Firebase Cloud Messaging API Admin", or the key was deleted. The owner makes a new key, stores it in place of the old one, and the next deploy reads it                                                        |
| `rejected` for any other reason                               | Read the answer in `push_attempts`. A push that FCM will not take, such as one larger than 4,000 bytes, is fixed in the app that builds it                                                                                                                                 |
| `attempts_exhausted`                                          | FCM kept saying "later". Look at [Firebase's status page](https://status.firebase.google.com). If it happens again with nothing there, read the answers in `push_attempts`                                                                                                 |
| `retry_limit_reached`                                         | Fix the cause that `push.delivery_failed` names. A database that does not answer has its own alerts                                                                                                                                                                        |

The service never sends a failed push again. Once the cause is fixed, the app that asked may send a new request, with a new id.
