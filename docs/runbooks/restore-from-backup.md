# Restore from backup

Restoring brings a product's database back from one of its dumps. It follows a migration or a mistake that damaged data, or a data disk that was lost. This page says how, and what the drill of 2026-12-11 measured on notifications.

## What there is to restore

- Every hour, at 17 minutes past, the host dumps each product's PostgreSQL to `s3://zigordev-platform-backups/<product>/<date>/<time>Z/`, where nobody can delete it for 30 days. [Backups](../cloud-first-deploy.md#backups), in the deploy guide, says how. A set is whole only once its file `complete` is there.
- To list one day's dumps of a product: `aws s3 ls --profile platform-ops --region eu-west-1 s3://zigordev-platform-backups/notifications/2026-12-11/`. Each folder's name, such as `141018Z`, is the time the dump began, in UTC.
- A restore loses everything written since its dump, up to an hour from the newest one. A fresh dump, which the script takes unless told otherwise, loses nothing, but it also keeps whatever is wrong in the rows. So it serves a drill, or a database whose files are damaged while its rows can still be read.
- After a lost data disk, each product's deploy brings it back with an empty database. Then restore the newest dump from before the loss: a fresh dump would only copy the empty database.

## The restore script

One script restores a product, on the host, as `root`. It lives in this page, at the end, and travels to the host only when it runs: a script installed under `host/root` would rebuild the host at every change. In order, it:

1. Refuses to start while a backup runs, from 13 to 19 minutes past the hour, while a deploy of the product holds its lock, while a copy from an earlier restore is left, or when the dump it is told to restore is not complete. Then it holds the product's deploy lock itself, so a deploy that starts meanwhile waits until the restore ends.
2. Stops the product's api.
3. With no `RESTORE_DUMP`, takes a fresh dump, so that nothing is lost, and restores that one. With `RESTORE_DUMP=<date>/<time>Z`, such as `2026-12-11/131700Z`, it restores that dump instead: the way back from damage that is older than the newest dump.
4. Downloads the dump, renames the live database to `<database>_before_restore`, and restores the dump under the live name.
5. Compares each table's rows with the counts taken with the dump. After a fresh dump, it also compares the rows, the owners and the privileges with the database from before, which must match exactly. After an older dump, it says how many tables and owner lines differ from the database from before.
6. Starts the api again, and waits until it is healthy.

If a step fails, the script puts everything back by itself: the database from before gets its name back, a half-restored copy, if there is one, stays as `<database>_failed_restore`, and the api starts again. One case is left as it is: with `RESTORE_DUMP`, an api that does not turn healthy keeps the restored database. The script starts the api without its migrations, which only a deploy runs, so a dump from before a migration may not fit the running version. Then deploy the version that matches the dump.

Every deploy runs the migrations that the database lacks. So when a migration did the damage, the next deploy of a version that still holds it runs it again on the restored data. Merge the migration's revert right after the restore, and nothing else to that product's `main` before it. Until the revert deploys, the api may fail, because it expects the migration.

Three variables pick what it restores. Each defaults to notifications:

| Variable           | Default             | Meaning                                                          |
| ------------------ | ------------------- | ---------------------------------------------------------------- |
| `RESTORE_PROJECT`  | `notifications`     | The product's compose project, which names its dumps             |
| `RESTORE_DATABASE` | `notifications_api` | The database to restore                                          |
| `RESTORE_DUMP`     | none                | The dump to restore, as `<date>/<time>Z`. None means a fresh one |

## Restore a product

1. The owner signs in on the laptop: `aws sso login --profile platform-ops`.
2. Pick the moment. Not from 13 to 19 minutes past the hour, which the script refuses. The product is down for about half a minute, which pages nobody: "An app cannot be reached from outside" fires only when the outside checks of every place have failed for 5 minutes, and each place checks every 5 minutes.
3. Save the script at the end of this page as `restore.sh`, and send it to the host, with the owner's yes. The first line below writes it from a clone of platform. Systems Manager runs it under `systemd-run`, the way the host's timers run, because the AWS CLI misbehaves when Systems Manager runs it directly:

   ```bash
   awk '/^## The script$/ { s = 1 } s && $0 == "\140\140\140" { exit } p { print } s && $0 == "\140\140\140bash" { p = 1 }' docs/runbooks/restore-from-backup.md > restore.sh
   host="$(aws ec2 describe-instances --profile platform-ops --region eu-west-1 --filters Name=tag:Name,Values=platform-host Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text)"
   jq -n --arg script "$(base64 < restore.sh | tr -d '\n')" '{commands: ["printf %s " + ($script | @sh) + " | base64 -d > /run/platform-restore.sh", "systemd-run --unit platform-restore --collect --wait --pipe /bin/bash /run/platform-restore.sh < /dev/null", "status=$?", "rm -f /run/platform-restore.sh", "exit $status"], executionTimeout: ["600"]}' > restore.json
   aws ssm send-command --profile platform-ops --region eu-west-1 --document-name AWS-RunShellScript --instance-ids "$host" --comment 'Restore from backup' --parameters file://restore.json --query Command.CommandId --output text
   ```

   For another product or an older dump, add each variable to the `systemd-run` line, after `--unit platform-restore`, such as `--setenv RESTORE_DUMP=2026-12-11/131700Z`.

4. Wait for it, and read what it printed. The waiter gives up after 100 seconds, so run it again while the status is `InProgress`:

   ```bash
   aws ssm wait command-executed --profile platform-ops --region eu-west-1 --command-id <command id> --instance-id "$host"
   aws ssm get-command-invocation --profile platform-ops --region eu-west-1 --command-id <command id> --instance-id "$host" --query '[Status, StandardOutputContent, StandardErrorContent]' --output text
   ```

5. Check that `https://notifications.zigordev.com/health` answers `ok`, and that Grafana's Explore shows `service.started` and no error in `{service_name="notifications-api"}`.
6. Once the product works on the restored data, drop the copy from before, with the owner's yes, because it deletes data. Until then every hourly dump holds it too. Not from 13 to 19 minutes past the hour, while the hourly dump may read it. Read the result as in step 4:

   ```bash
   jq -n '{commands: ["if systemctl is-active --quiet platform-backup.service; then echo \"a backup runs now\"; exit 1; fi", "docker exec --user postgres \"$(docker ps -q --filter label=com.docker.compose.project=notifications --filter label=com.zigordev.backup=postgres)\" psql -X -q -c \"DROP DATABASE notifications_api_before_restore\""]}' > drop.json
   aws ssm send-command --profile platform-ops --region eu-west-1 --document-name AWS-RunShellScript --instance-ids "$host" --comment 'Drop the copy from before the restore' --parameters file://drop.json --query Command.CommandId --output text
   ```

## When it stops

| It prints                                                                                     | What to do                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `a backup runs now`, or `the hourly backup starts at :17`                                     | Send it again after 20 minutes past the hour                                                                                                                                                                                                        |
| `a deploy of <product> holds its lock`                                                        | A deploy runs. Send it again once the product's run on `main` is done                                                                                                                                                                               |
| `<database>_before_restore is left from an earlier restore`, or the same of `_failed_restore` | The owner decides whether to drop that copy, as in step 6, before restoring again                                                                                                                                                                   |
| `RESTORE_DUMP must look like ...`, or `<product> has no complete dump ...`                    | Pick a dump from the list, as "What there is to restore" says, and name it as `<date>/<time>Z`                                                                                                                                                      |
| `<product> has no database <database>`, or `no ... container of <product> runs`               | The product does not run on the host, or its database was dropped. Run the product's last deploy job again, with the owner's yes: its migrations make the role and an empty database. Then restore the newest dump from before, with `RESTORE_DUMP` |
| `<n> connections to <database> are open`                                                      | Something other than the api uses the database. The script lists who, and has started the api again. Stop that, then send it again                                                                                                                  |
| `the newest dump, ..., is older than the stop`                                                | The fresh dump failed, and the api runs again on the database from before. On the host, `sudo journalctl -u platform-backup.service --since -15min` says why                                                                                        |
| `pg_restore: error: ...`, or a line that says the restored rows, owners or privileges differ  | The dump does not restore as it was taken. The database from before is back, and a half-restored copy, if there is one, is kept as `<database>_failed_restore`. Restore an older dump with `RESTORE_DUMP`, once the owner has dropped that copy     |
| `the api is '<state>' after 120 s; the restored ... stays`                                    | The restored dump comes from an older version of the schema. Deploy the version that matches it, or restore a newer dump                                                                                                                            |
| `the api is '<state>' after 120 s`, followed by `undo:` lines                                 | After a fresh dump, the database from before is back, and the api fails on it too. Its logs in Grafana's Explore say why                                                                                                                            |
| `UNDO FAILED`                                                                                 | Put it right by hand in a Session Manager shell: `\l` in `psql` lists the databases, `ALTER DATABASE ... RENAME TO ...` gives the live name back, and `docker start` starts the api                                                                 |

## What to expect

- The drill of 2026-12-11 stopped notifications for 26 seconds, from the stop to a healthy container. The fresh dump took 15 of them, because it dumps every product, and the restore of 74 KB less than 2.
- While the api is stopped, the address answers `404`, because no container serves it. A request that was under way as the api stopped can hang for a few seconds.
- Requests that products send over Kafka meanwhile wait there, and the service handles them once it is back: it marks a message as read only after handling it. Emails already queued are in the dump, and go out afterwards.
- After an older dump, what the service did since that dump is gone from its database. Kafka does not send those requests again, because the service had already handled them, and an email that was still waiting at the time of the dump may go out a second time.
- One place's outside check may fail, if it runs during the outage. Its result stays failed until its next check, 5 minutes later, and pages nobody while another place passes. Loki holds the times the checks really ran: `{service_name="notifications"} |~ "msg=\"Check (failed|succeeded)"`. Prometheus repeats each result every minute or two, so the times of `probe_success` are not the times of the checks.

## Test it

This is the drill of step 7.1. It takes about 15 minutes, and needs the owner's sign-in, a yes to send the script, and a yes to drop the copy from before.

1. Check that no run of the product is in progress: `gh run list --repo zigordev/notifications --limit 3`.
2. Start a probe on the laptop. It asks `/health` once a second for 15 minutes, and writes the time, the answer's code and `status`:

   ```bash
   for i in $(seq 900); do
     rm -f answer.json
     code="$(curl --silent --max-time 5 --output answer.json --write-out '%{http_code}' https://notifications.zigordev.com/health)"
     echo "$(date -u +%T) $code $(jq -Rr 'fromjson? | objects | .status' answer.json 2>/dev/null)"
     sleep 1
   done > probe.txt
   ```

3. Restore as above, with no `RESTORE_DUMP`, so the fresh dump makes it lose nothing.
4. Stop the probe. `grep -v ' 200 ' probe.txt` shows the answers that failed, and so how long the product was down. In Grafana Cloud, Alerting's History shows whether any alert changed state.
5. Add a line to "Last runs" below.

## Last runs

| Date       | Product       | Dump                                       | Down                                                                                                                                                                                    | Notes                                                                                                                                                                                                                                                               |
| ---------- | ------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-11 | notifications | A fresh one, `141018Z`: 20 tables, 78 rows | 26 s on the host, 14:10:10 to 14:10:36 UTC. From outside, 18 of 756 answers from 14:09:54 to 14:24:53 UTC failed, all from 14:10:11 to 14:10:36: 17 `404` and one request that hung 5 s | The rows, owners and privileges of 79 objects matched. Frankfurt's outside check ran at 14:10:21 and failed, London's passed at 14:11:41, and no alert changed state. No warning or error in the logs. The copy from before was dropped at 14:47:55 UTC with step 6 |

## The script

The drill sent it as it is here, but for `RESTORE_DUMP` and the wording of two messages. `RESTORE_DUMP` came the same day, and was tried on throwaway copies only: a damaged database brought back from an older dump, a name that does not exist or is malformed, and an api that stays unhealthy. Every path that stops was tried on such copies before the drill: copies of notifications' database made by its own migrations, a stand-in app that writes a row every second, and the host's own `platform-backup`, with stand-ins for the AWS CLI, `systemctl` and `flock`. Those stand-ins are not in the repo, so a change to the script needs the same trial again before it runs in production. On 2026-12-11 the script as this page holds it, written out with the first line of step 3, passed a fresh restore and a restore of an older dump on such copies, and the drop of step 6 ran there too. Packed and unpacked as step 3 sends it, it stays the same to the byte.

```bash
set -euo pipefail

project="${RESTORE_PROJECT:-notifications}"
db="${RESTORE_DATABASE:-notifications_api}"
from="${RESTORE_DUMP:-fresh}"
bucket="${PLATFORM_BACKUP_BUCKET:-zigordev-platform-backups}"
region="${PLATFORM_BACKUP_REGION:-eu-west-1}"
work="${PLATFORM_BACKUP_STATE:-/srv/data/platform/backups}"
lock_root="${PLATFORM_DEPLOY_LOCKS:-/run/lock}"
longest_stop="${RESTORE_LONGEST_STOP:-150}"
kept="${db}_before_restore"
broken="${db}_failed_restore"
counts="SELECT format('%I.%I', n.nspname, c.relname) || E'\\t' || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE c.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1"
owners="SELECT 'database ' || pg_get_userbyid(datdba) || ' ' || coalesce(datacl::text, '-') FROM pg_database WHERE datname = current_database() UNION ALL SELECT 'schema ' || quote_ident(nspname) || ' ' || pg_get_userbyid(nspowner) || ' ' || coalesce(nspacl::text, '-') FROM pg_namespace WHERE nspname NOT LIKE 'pg\\_%' AND nspname <> 'information_schema' UNION ALL SELECT c.relkind::text || ' ' || format('%I.%I', n.nspname, c.relname) || ' ' || pg_get_userbyid(c.relowner) || ' ' || coalesce(c.relacl::text, '-') FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema' UNION ALL SELECT 'function ' || p.oid::regprocedure::text || ' ' || pg_get_userbyid(p.proowner) || ' ' || coalesce(p.proacl::text, '-') FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname NOT LIKE 'pg\\_%' AND n.nspname <> 'information_schema' ORDER BY 1"
stage=checks
api=""
dir=""
stopped_at=0

say() {
  printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*"
}

fail() {
  say "$*" >&2
  exit 1
}

sql() {
  local name="$1"
  shift
  docker exec --user postgres "$pg" psql -X -q -At -v ON_ERROR_STOP=1 --dbname "$name" "$@"
}

present() {
  [ "$(sql postgres -c "SELECT count(*) FROM pg_database WHERE datname = '$1'")" = 1 ]
}

connections() {
  sql postgres -c "SELECT count(*) FROM pg_stat_activity WHERE datname = '$1' AND pid <> pg_backend_pid()"
}

listed() {
  aws s3api list-objects-v2 --region "$region" --bucket "$bucket" --prefix "$1" --query 'Contents[].Key' --output text < /dev/null
}

total() {
  awk -F '\t' '{ sum += $2 } END { print sum + 0 }' "$1"
}

undo() {
  local status=$? ok=yes
  trap - EXIT
  set +e
  if [ "$status" -ne 0 ] && { [ "$stage" = stopped ] || [ "$stage" = renamed ] || [ "$stage" = started ]; }; then
    say "undo: the restore stopped during '$stage'"
    if [ "$stage" = started ]; then
      docker stop $api > /dev/null || ok=no
    fi
    if [ "$stage" = renamed ] || [ "$stage" = started ]; then
      if present "$db"; then
        sql postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$db' AND pid <> pg_backend_pid()" > /dev/null
        sql postgres -c "ALTER DATABASE \"$db\" RENAME TO \"$broken\"" || ok=no
        say "undo: kept the failed copy as $broken"
      fi
      sql postgres -c "ALTER DATABASE \"$kept\" RENAME TO \"$db\"" || ok=no
      say "undo: $db is the database from before again"
    fi
    docker start $api > /dev/null || ok=no
    say "undo: started the api again"
    if [ "$ok" = no ]; then
      say "UNDO FAILED: check the databases and the api by hand" >&2
    fi
  fi
  if [ -n "$dir" ]; then
    rm -rf "$dir"
  fi
  if [ "$stopped_at" -gt 0 ]; then
    say "the api was stopped for $(($(date +%s) - stopped_at)) s"
  fi
  exit "$status"
}

pg="$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter label=com.zigordev.backup=postgres)"
[ -n "$pg" ] || fail "no database container of $project runs"
[ "$(printf '%s\n' "$pg" | wc -l | tr -d ' ')" = 1 ] || fail "more than one database container of $project runs"
present "$db" || fail "$project has no database $db"
! present "$kept" || fail "$kept is left from an earlier restore"
! present "$broken" || fail "$broken is left from an earlier restore"
if systemctl is-active --quiet platform-backup.service; then
  fail "a backup runs now; try again once it ends"
fi
minute="$(date -u +%M)"
if [ "${minute#0}" -ge 13 ] && [ "${minute#0}" -le 19 ]; then
  fail "the hourly backup starts at :17; try again after :20"
fi
if [ "$from" != fresh ]; then
  [[ "$from" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}/[0-9]{6}Z$ ]] || fail "RESTORE_DUMP must look like 2026-12-11/131700Z, not '$from'"
  printf '%s\n' $(listed "$project/$from/") | grep -qx "$project/$from/complete" || fail "$project has no complete dump $from"
fi

mkdir -p "$lock_root"
exec 9> "$lock_root/platform-deploy-$project.lock"
flock --wait 60 9 || fail "a deploy of $project holds its lock"
say "holding the deploy lock of $project"
api="$(docker ps -q --filter "label=com.docker.compose.project=$project" --filter "label=com.docker.compose.service=$project-api" | tr '\n' ' ')"
[ -n "${api// /}" ] || fail "no api container of $project runs"
mkdir -p "$work"
dir="$(mktemp -d "$work/.restore.XXXXXX")"
trap undo EXIT

stage=stopped
stopped_at="$(date +%s)"
docker stop $api > /dev/null
stop_stamp="$(date -u +%Y-%m-%d/%H%M%SZ)"
say "stopped the api"

if [ "$from" = fresh ]; then
  systemctl start platform-backup.service || say "the backup reported a failure; looking for the dump of $project anyway"
  newest="$(printf '%s\n' $(listed "$project/") | grep '/complete$' | sort | tail -n 1 || true)"
  [ -n "$newest" ] || fail "$project has no complete dump"
  stamp="${newest#"$project"/}"
  stamp="${stamp%/complete}"
  if [[ "$stamp" < "$stop_stamp" ]]; then
    fail "the newest dump, $stamp, is older than the stop at $stop_stamp"
  fi
else
  stamp="$from"
fi
aws s3 cp --recursive --only-show-errors --region "$region" "s3://$bucket/$project/$stamp/" "$dir/" < /dev/null
grep -qx "$db" "$dir/databases" || fail "the dump of $stamp holds no $db"
[ -s "$dir/$db.dump" ] && [ -s "$dir/$db.counts" ] || fail "the dump of $stamp lacks its files"
say "downloaded the dump of $stamp, $(wc -c < "$dir/$db.dump" | tr -d ' ') bytes"

if [ "$(($(date +%s) - stopped_at))" -gt "$longest_stop" ]; then
  fail "the api has been stopped longer than $longest_stop s before the restore began"
fi
open="$(connections "$db")"
if [ "$open" != 0 ]; then
  sql postgres -c "SELECT usename, application_name, state FROM pg_stat_activity WHERE datname = '$db'"
  fail "$open connections to $db are open"
fi

stage=renamed
sql postgres -c "ALTER DATABASE \"$db\" RENAME TO \"$kept\""
say "renamed $db to $kept"
timeout 120 docker exec -i --user postgres "$pg" pg_restore --exit-on-error --create --dbname postgres < "$dir/$db.dump"
say "restored $db"
sql "$db" -c "$counts" > "$dir/$db.restored"
cmp -s "$dir/$db.counts" "$dir/$db.restored" || fail "the rows of the restored $db differ from the counts taken with the dump"
say "the rows match the counts taken with the dump: $(wc -l < "$dir/$db.counts" | tr -d ' ') tables, $(total "$dir/$db.counts") rows"
sql "$kept" -c "$counts" > "$dir/$db.before"
sql "$db" -c "$owners" > "$dir/$db.owners"
sql "$kept" -c "$owners" > "$dir/$db.owners-before"
if [ "$from" = fresh ]; then
  cmp -s "$dir/$db.before" "$dir/$db.restored" || fail "the rows of the restored $db differ from $kept"
  cmp -s "$dir/$db.owners-before" "$dir/$db.owners" || fail "the owners or privileges in the restored $db differ from $kept"
  say "the rows, owners and privileges match the database from before: $(wc -l < "$dir/$db.owners" | tr -d ' ') objects"
else
  say "the database from before had $(total "$dir/$db.before") rows; tables whose rows differ from it: $(diff "$dir/$db.before" "$dir/$db.restored" | grep -c '^>' || true)"
  say "lines of owners or privileges that differ from the database from before: $(diff "$dir/$db.owners-before" "$dir/$db.owners" | grep -c '^[<>]' || true)"
fi

stage=started
docker start $api > /dev/null
say "started the api"
health=starting
for _ in $(seq 1 120); do
  health="$(docker inspect --format '{{.State.Health.Status}}' $api | sort -u | tr '\n' ' ')"
  health="${health% }"
  if [ "$health" = healthy ]; then
    break
  fi
  sleep 1
done
if [ "$health" != healthy ] && [ "$from" != fresh ]; then
  stage=kept
  fail "the api is '$health' after 120 s; the restored $db stays, beside $kept: deploy the version that matches the dump of $stamp"
fi
[ "$health" = healthy ] || fail "the api is '$health' after 120 s"
say "the api is healthy"
stage=done
say "restored $project from the dump of $stamp; $kept stays until the owner says to drop it"
```
