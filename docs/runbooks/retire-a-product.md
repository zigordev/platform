# Retire a product

Retiring takes a product off the platform for good: its address, its deploys, its database, its Kafka user and topics, its repo and images, and what it left on the laptops. It is done by hand, because no pipeline deletes data. It follows a fixed order, because some steps break the others when they come too early. The first run retired the playground on 2026-12-23, as [toolkit's record 0098](https://github.com/zigordev/toolkit/blob/main/docs/adr/0098-the-playground-is-retired-and-new-work-is-built-in-the-products.md) says.

Every merge, apply and deletion below waits for the owner's yes, one at a time, as the core rules ask. The owner deletes parameters and secrets. A session never does.

## What goes, and what stays

| Where                 | What goes                                                                                                         | Who removes it                                         |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| notifications         | The product's app in `producers.json`, and its push key's name, if it sends push                                  | A pull request in notifications                        |
| `infra/products.json` | Its outside check, then its address in Cloudflare, its deploy command and role, and the host's rights             | Two pull requests here, each applied after an approval |
| `infra/github`        | Its repo's settings, ruleset and environments. The apply archives the repo                                        | The second of those pull requests                      |
| `stack/`              | Its Kafka user, topics and rules in `KAFKA_SETUP`, and its Kafka password                                         | A pull request here                                    |
| Parameter Store       | Everything under `/<product>/`, the record `/platform/deploy/<product>`, and its push key under `/notifications/` | The owner                                              |
| The host              | Its containers, network, database volume, images, deploy folder, lock, backup state and metric lines              | Script 2, with the owner's yes                         |
| The Kafka broker      | Its consumer groups, rules, topics and user, on the host and on each laptop                                       | Script 3, with the owner's yes                         |
| The product files     | Its folder in the bucket `zigordev-platform-product-files`, if its entry said `"files": true`                     | The owner, from the laptop                             |
| GitHub                | The archived repo, and its images in GHCR                                                                         | `gh`, with the owner's yes                             |
| Firebase, test phones | Its apps                                                                                                          | The owner                                              |
| Each laptop           | Its containers, volume, network, images and folder, its Firebase client, and its app on the simulators            | By hand, with the owner's yes                          |
| The docs              | Every page, board and measure that names it                                                                       | A pull request in each repo                            |

Some things stay:

- Git history, and accepted decision records, which are never edited.
- Its dumps in S3. The bucket locks each dump for 30 days and deletes it after 30, so the last one is gone 30 days after the clean-up.
- Its logs, metrics and traces in Grafana Cloud, until Grafana Cloud's retention drops them.
- GitHub keeps a deleted repo for 90 days and a deleted image for 30, and the owner can restore them from their settings, as GitHub's pages said on 2026-12-23. A repo whose fork network still holds other repos cannot be restored.
- Copies that others made of a public repo or image.

## The order

1. **notifications stops reading it.** Its app leaves `apps/notifications-api/producers.json`, and its push key's name leaves `.env.production.example` and `compose.production.yaml`, if it sends push. notifications' `/health` has a part `topics`, which fails when the topic of an app in that file is missing. So this change deploys before step 7 deletes the topics.
2. **The outside check goes.** In `infra/products.json`, the product's entry says `"live": false` and drops `"answeredBy"`. The owner approves the apply, whose plan destroys only the check. The check goes first because `infra/run.sh` applies `cloudflare` before `grafana`. If the address went in the same apply, the check would fail for 5 minutes, and "An app cannot be reached from outside" would wake the owner's phone.
3. **The shared services stop making its Kafka parts.** Its topics, user and rules leave `KAFKA_SETUP` in `stack/compose.yaml`, and its Kafka password leaves `compose.production.yaml`, `compose.local.yaml` and `.env.production.example`. `kafka-setup` only adds, so nothing is removed yet. CI's job "Shared services" starts notifications from the image pinned in `compose.local.yaml`, so pin an image built after step 1.
4. **Its address and its deploys go.** Its entry leaves `infra/products.json`, and its repo leaves `local.repos` in `infra/github/locals.tf`. The apply deletes its record in Cloudflare, the command `platform-deploy-<product>` and its role, and the host's right to read `/<product>/*`. It removes the repo's settings, ruleset and environments, then archives the repo, because `archive_on_destroy` is set on every repo.
   - Merge this only once the run of step 3's merge on `main` has started. On `main` one run runs, and a run that waits for an approval counts. One more waits, and a newer waiting run cancels the older one.
5. **The owner deletes its parameters**: everything under `/<product>/`, the record `/platform/deploy/<product>`, and `/notifications/NOTIFICATIONS_API_FCM_KEY_<APP>` if it sent push.
   - Not before step 3's shared services are deployed. A deploy of the shared services that fails puts the version before back, and that version reads the product's Kafka password.
   - Not after step 6. At boot, `platform-redeploy` brings back every product recorded under `/platform/deploy` that has no containers. Script 2 refuses to run while the record is there.
6. **The host.** Script 1 lists what the product left, and script 2 removes it. Script 2 deletes the database, so it waits for the owner's yes, and the dumps keep the data for 30 days. It also deletes the product's lines from the backup metrics. Left there, they would grow old, and "A backup is too old" would fire once they passed 2 hours.
7. **Kafka.** Script 1 lists the product's Kafka parts too, and script 3 removes them, with the owner's yes, once step 1 is deployed. Script 3 removes the user, its consumer groups, notifications' four topics for it, and every rule on those topics and groups. A line of step 3 that named anything else, such as a topic of the product's own, is removed by hand with the same tools.
8. **The product files**, if its entry said `"files": true`. The owner runs `aws s3 rm --recursive s3://zigordev-platform-product-files/<product>/ --profile platform-ops --region eu-west-1`.
9. **GitHub**, with the owner's yes: `gh repo delete zigordev/<product> --yes`, and `gh api -X DELETE /user/packages/container/<image>` for each of its images. `gh auth refresh -s delete_repo,delete:packages` adds the two scopes these need. GitHub does not delete a public image when one of its versions has more than 5,000 downloads.
10. **Firebase and the test phones.** The owner removes the product's apps from its Firebase projects, under Project settings, and from the test phones.
11. **Each laptop**, with the owner's yes:
    - its containers, volume and network, which `docker ps -a`, `docker volume ls` and `docker network ls` list with `--filter label=com.docker.compose.project=<product>`, and its images, but not one that another project uses;
    - the repo's folder;
    - its entry in the `client` list of `~/.config/zigordev/firebase/zigordev-test.google-services.json`, if its Android app used the test project;
    - its app on each simulator: `xcrun simctl uninstall <device> com.zigordev.<product>`;
    - its Kafka parts on the laptop's broker: script 3, saved as `retire-kafka.sh` the way the next section saves a script, then run in a terminal with `RETIRE_PROJECT=<product> bash retire-kafka.sh`. Only once the laptop's shared services run a `@zigordev/stack` released after step 3. An older one runs a notifications image that still reads the product's topics, and stops when one is missing, and its `kafka-setup` makes them again at the next start.
12. **The docs**: the catalog, the architecture board, the measures, and every page that names the product, in the pull requests of steps 1 to 4 where they can.
13. **Check.** `https://notifications.zigordev.com/health` and every other product's `/health` answer `ok`. `dig +short <product>.zigordev.com` prints nothing. Script 1 finds nothing left.

## Run a script on the host

The scripts are at the end of this page. Like the restore script, they travel to the host only when they run, so changing them does not rebuild the host. Script 1 changes nothing. Scripts 2 and 3 delete data, so each waits for the owner's yes.

1. The owner signs in on the laptop: `aws sso login --profile platform-ops`.
2. Pick the moment. Script 2 refuses to run from 13 to 19 minutes past the hour, while the hourly backup runs.
3. In a clone of platform, save the script under its heading, and send it with the product's compose project, such as `bakery`. Systems Manager runs it under `systemd-run`, the way the host's timers run, because the AWS CLI misbehaves when Systems Manager runs it directly. For script 1:

   ```bash
   awk -v h='### 1. List what the product left' '$0 == h { s = 1 } s && $0 == "\140\140\140" { exit } p { print } s && $0 == "\140\140\140bash" { p = 1 }' docs/runbooks/retire-a-product.md > retire.sh
   host="$(aws ec2 describe-instances --profile platform-ops --region eu-west-1 --filters Name=tag:Name,Values=platform-host Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].InstanceId' --output text)"
   jq -n --arg script "$(base64 < retire.sh | tr -d '\n')" --arg product 'bakery' '{commands: ["printf %s " + ($script | @sh) + " | base64 -d > /run/platform-retire.sh", "systemd-run --unit platform-retire --collect --wait --pipe --setenv RETIRE_PROJECT=" + ($product | @sh) + " /bin/bash /run/platform-retire.sh < /dev/null", "status=$?", "rm -f /run/platform-retire.sh", "exit $status"], executionTimeout: ["600"]}' > retire.json
   aws ssm send-command --profile platform-ops --region eu-west-1 --document-name AWS-RunShellScript --instance-ids "$host" --comment 'Retire a product' --parameters file://retire.json --query Command.CommandId --output text
   ```

   For script 2 or 3, put its heading in the first line. A product whose Kafka user is not `<product>-api` also gets `--setenv RETIRE_KAFKA_USER=<user>` after its `RETIRE_PROJECT`.

4. Wait for it, and read what it printed. The waiter gives up after 100 seconds, so run it again while the status is `InProgress`:

   ```bash
   aws ssm wait command-executed --profile platform-ops --region eu-west-1 --command-id <command id> --instance-id "$host"
   aws ssm get-command-invocation --profile platform-ops --region eu-west-1 --command-id <command id> --instance-id "$host" --query '[Status, StandardOutputContent, StandardErrorContent]' --output text
   ```

Read script 1's list before sending script 2 or 3. Script 2 removes what the list shows under the product's compose project, and script 3 what it shows for the product's Kafka user. Whatever else the list shows is left for a person to judge.

## When it stops

| It prints                                                                            | What to do                                                                                                                                      |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `RETIRE_PROJECT must name one product`                                               | Pass the product's compose project in lower case, and its Kafka user if it is not `<product>-api`. Never platform, notifications or their users |
| `stopped: a backup or a restore test runs now`, or `the hourly backup starts at :17` | Send it again after 20 minutes past the hour                                                                                                    |
| `stopped: the deploy records could not be read`                                      | Parameter Store did not answer the host. Send it again a few minutes later                                                                      |
| `stopped: /platform/deploy/<product> is still recorded`                              | The owner deletes that parameter first, as step 5 says                                                                                          |
| `stopped: a deploy of <product> holds its lock`                                      | A deploy runs, so step 4 has not been applied. Wait for the run, and check that the product's deploy command is gone                            |
| `kept <image>, named by: ..., used by: ...`                                          | Another product's release names that image, or a container of another project uses it. Nothing to do                                            |
| `conflict: unable to remove repository reference`                                    | A container of another project uses one of the product's own images. Script 1 lists the images, and that container decides                      |
| `stopped: no Kafka broker runs here`                                                 | The shared services are down. [The Kafka broker is down](kafka-broker-is-down.md) says what to do                                               |
| `these groups still have members`                                                    | Something still reads as the product's Kafka user, after a minute of tries. Script 1 lists the product's containers: stop the one that reads    |
| `rules:` above 0 in the last lines                                                   | The user has a rule on another resource. Script 1 lists it, and `kafka-acls.sh --remove --force` with that resource removes it                  |
| `probe exit:` with a number other than 0                                             | Kafka refused a step. Read the error above it                                                                                                   |

## Last runs

| Date       | Product    | What it removed                                                                                                                                                                                                       | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------- | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-23 | playground | On the host at 16:24 UTC: 4 containers, the network, the database volume of 64 MB, 4 images, the deploy folder, 4 backup state files and the metric lines. On Kafka at 16:25: 1 group, 5 rules, 4 topics and the user | Steps 1 to 4 were [notifications#82](https://github.com/zigordev/notifications/pull/82), [#168](https://github.com/zigordev/platform/pull/168), [#171](https://github.com/zigordev/platform/pull/171) and [#169](https://github.com/zigordev/platform/pull/169). The host gained 216 MB of memory and 1.7 GB of disk. `postgres:18.7-alpine3.24` stayed, because releases of cv and notifications name it, and the broker's 9 other topics stayed. The laptop broker's parts wait until it runs `@zigordev/stack` 1.18.0 or later |

## The scripts

The playground's run of 2026-12-23 sent scripts 2 and 3 with its names written in, and with its one outside image named in script 2. The forms below take the names from `RETIRE_PROJECT` and `RETIRE_KAFKA_USER`, find the images by themselves, also stop while the product is still recorded or a restore test runs, and delete every group of the Kafka user, listing the groups again until none is left. After the clean-up, the same day, script 1 ran in this form on the host for the playground, sent as the section above says, and found nothing left in 13 seconds. Script 3 ran in this form on the laptop for a name that does not exist: every Kafka command passed, and nothing changed. In this form, scripts 2 and 3 have not yet removed anything.

### 1. List what the product left

It changes nothing. It also lists the images that the product's containers share with other products' releases, which script 2 keeps.

```bash
set -uo pipefail

p="${RETIRE_PROJECT:-}"
user="${RETIRE_KAFKA_USER:-$p-api}"
if ! [[ "$p" =~ ^[a-z][a-z0-9-]*$ && "$user" =~ ^[a-z][a-z0-9-]*$ ]] ||
  [[ "$p" == platform || "$p" == notifications || "$user" == notifications-api || "$user" == admin || "$user" == setup ]]; then
  echo "RETIRE_PROJECT must name one product, and RETIRE_KAFKA_USER its own Kafka user" >&2
  exit 1
fi
echo "time: $(date -u +%H:%M:%SZ), product $p, kafka user $user"
echo "backup and restore test: $(systemctl is-active platform-backup.service platform-restore-test.service | paste -s -d ' ' -)"
answer="$(aws --region eu-west-1 ssm get-parameters-by-path --path /platform/deploy --output json)"
if printf '%s' "$answer" | jq -e 'type == "object"' > /dev/null 2>&1; then
  echo "deploy record: $(printf '%s' "$answer" | jq -r --arg name "/platform/deploy/$p" 'if any(.Parameters[]; .Name == $name) then "still there" else "none" end')"
else
  echo "deploy record: could not be read"
fi
echo "deploy lock file: $(ls "/run/lock/platform-deploy-$p.lock" 2> /dev/null || echo none)"
echo "--- containers"
docker ps -a --filter "label=com.docker.compose.project=$p" --format '{{.Names}} | {{.Image}} | {{.Status}}'
echo "--- volumes"
for v in $(docker volume ls -q --filter "label=com.docker.compose.project=$p"); do
  echo "$v | $(du -sh "$(docker volume inspect --format '{{.Mountpoint}}' "$v")" 2> /dev/null | cut -f1)"
done
echo "--- networks"
docker network ls --filter "label=com.docker.compose.project=$p" --format '{{.Name}}'
echo "--- images named after it"
docker image ls --digests --format '{{.Repository}}:{{.Tag}} | {{.Digest}} | {{.Size}}' | grep -E "^ghcr\.io/zigordev/$p-" || echo none
echo "--- other images its containers use, and the other products whose releases name them"
for img in $(docker ps -a --filter "label=com.docker.compose.project=$p" --format '{{.Image}}' | grep -v -E "^ghcr\.io/zigordev/$p-" | sort -u); do
  named="$(grep -l -F "$img" /var/lib/platform/deploy/*/releases/*/compose*.yaml 2> /dev/null | grep -v "^/var/lib/platform/deploy/$p/" | cut -d/ -f6 | sort -u | paste -s -d ' ' -)"
  echo "$img | named by: ${named:-no other product}"
done
echo "--- files"
du -sh "/var/lib/platform/deploy/$p" 2> /dev/null || echo "no deploy folder"
ls /srv/data/platform/backups | grep -E "^$p\." || echo "no backup state"
echo "backup metric lines: $(cat /var/lib/platform/metrics/backup-*.prom 2> /dev/null | grep -c "compose_project=\"$p\"")"
echo "--- kafka"
broker="$(docker ps -q --filter label=com.docker.compose.project=platform --filter label=com.docker.compose.service=kafka)"
if [ -z "$broker" ]; then
  echo "no Kafka broker runs here"
else
  image="$(docker inspect --format '{{.Image}}' "$broker")"
  docker exec "$broker" sh -c 'printf "%s\n" "$KAFKA_SETUP_PASSWORD"' |
    docker run --rm -i --name "zigordev-probe-retire-$p" --network zigordev --user 1000:1000 \
      --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true --memory 512m --cpus 1 \
      -e KAFKA_HEAP_OPTS='-Xms64m -Xmx256m' -e KAFKA_JVM_PERFORMANCE_OPTS='-XX:TieredStopAtLevel=1 -XX:+UseSerialGC' \
      -e "RETIRE_KAFKA_USER=$user" --entrypoint bash "$image" -c '
        set -uo pipefail
        read -r pw
        printf "%s\n" "security.protocol=SASL_PLAINTEXT" "sasl.mechanism=SCRAM-SHA-512" \
          "sasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username=\"setup\" password=\"$pw\";" \
          > /tmp/setup.properties
        unset pw
        bin=/opt/kafka/bin
        s=(--bootstrap-server kafka:9092 --command-config /tmp/setup.properties)
        u="$RETIRE_KAFKA_USER"
        echo "topics:"
        "$bin/kafka-topics.sh" "${s[@]}" --list | grep -F "$u"
        echo "rules:"
        "$bin/kafka-acls.sh" "${s[@]}" --list | grep -F "$u"
        echo "groups:"
        "$bin/kafka-consumer-groups.sh" "${s[@]}" --list | grep -F "$u"
        echo "users:"
        "$bin/kafka-configs.sh" "${s[@]}" --describe --entity-type users | grep -F "$u"
        true
      '
  echo "probe exit: $?"
  docker rm -f "zigordev-probe-retire-$p" > /dev/null 2>&1 || true
fi
echo "--- room"
free -m | awk 'NR == 2 { print "memory available MB: " $7 }'
df -h --output=target,avail /var/lib/containerd /srv/data | tail -n +2
```

### 2. Remove it from the host

It deletes the product's database. Before any change, it stops while a backup or a restore test runs, from 13 to 19 minutes past the hour, while the product is still recorded under `/platform/deploy`, or while a deploy of the product holds its lock. Then it holds that lock itself. It removes only the images under the product's own name that its containers and releases name, and an outside image only when no other release names it and no other container uses it.

```bash
set -euo pipefail

p="${RETIRE_PROJECT:-}"
deploy_root=/var/lib/platform/deploy
backups=/srv/data/platform/backups
metrics=/var/lib/platform/metrics
if ! [[ "$p" =~ ^[a-z][a-z0-9-]*$ ]] || [[ "$p" == platform || "$p" == notifications ]]; then
  echo "RETIRE_PROJECT must name one product" >&2
  exit 1
fi
echo "time: $(date -u +%H:%M:%SZ), product $p"
if systemctl is-active --quiet platform-backup.service || systemctl is-active --quiet platform-restore-test.service; then
  echo "stopped: a backup or a restore test runs now"
  exit 1
fi
minute=$((10#$(date -u +%M)))
if [ "$minute" -ge 13 ] && [ "$minute" -le 19 ]; then
  echo "stopped: the hourly backup starts at :17"
  exit 1
fi
answer="$(aws --region eu-west-1 ssm get-parameters-by-path --path /platform/deploy --output json)" || answer=""
if ! printf '%s' "$answer" | jq -e 'type == "object"' > /dev/null 2>&1; then
  echo "stopped: the deploy records could not be read"
  exit 1
fi
if printf '%s' "$answer" | jq -e --arg name "/platform/deploy/$p" 'any(.Parameters[]; .Name == $name)' > /dev/null; then
  echo "stopped: /platform/deploy/$p is still recorded, so the next boot would bring $p back"
  exit 1
fi
exec 9> "/run/lock/platform-deploy-$p.lock"
if ! flock --nonblock 9; then
  echo "stopped: a deploy of $p holds its lock"
  exit 1
fi
own="$({
  docker ps -a --filter "label=com.docker.compose.project=$p" --format '{{.Image}}'
  cat "$deploy_root/$p"/releases/*/compose*.yaml 2> /dev/null
} | grep -o -E "ghcr\.io/zigordev/$p-[a-z0-9-]+" | sort -u || true)"
outside="$(docker ps -a --filter "label=com.docker.compose.project=$p" --format '{{.Image}}' | grep -v -E "^ghcr\.io/zigordev/$p-" | sort -u || true)"

echo "--- containers"
ids="$(docker ps -a -q --filter "label=com.docker.compose.project=$p")"
if [ -n "$ids" ]; then
  docker stop --time 30 $ids > /dev/null
  docker rm $ids > /dev/null
fi
echo "left: $(docker ps -a -q --filter "label=com.docker.compose.project=$p" | wc -l)"

echo "--- network"
for n in $(docker network ls -q --filter "label=com.docker.compose.project=$p"); do
  docker network rm "$n" > /dev/null
done
echo "left: $(docker network ls -q --filter "label=com.docker.compose.project=$p" | wc -l)"

echo "--- database"
for v in $(docker volume ls -q --filter "label=com.docker.compose.project=$p"); do
  docker volume rm "$v" > /dev/null
  echo "deleted $v"
done
echo "left: $(docker volume ls -q --filter "label=com.docker.compose.project=$p" | wc -l)"

echo "--- images"
for repo in $own; do
  docker image ls --digests --no-trunc --format '{{.Tag}}|{{.Digest}}' "$repo" |
    while IFS='|' read -r tag digest; do
      name="$repo:$tag"
      if [ "$tag" = "<none>" ]; then
        name="$repo@$digest"
      fi
      docker image rm "$name" > /dev/null
      echo "removed $name"
    done
done
for img in $outside; do
  named="$(grep -l -F "$img" "$deploy_root"/*/releases/*/compose*.yaml 2> /dev/null | grep -v "^$deploy_root/$p/" | cut -d/ -f6 | sort -u | paste -s -d ' ' - || true)"
  users="$(docker ps -a --filter "ancestor=$img" --format '{{.Names}}' | paste -s -d ' ' - || true)"
  if [ -z "$named" ] && [ -z "$users" ]; then
    docker image rm "$img" > /dev/null
    echo "removed $img"
  else
    echo "kept $img, named by: ${named:-no other release}, used by: ${users:-no container}"
  fi
done
echo "left: $(for repo in $own; do docker image ls -q "$repo"; done | wc -l) of its own"

echo "--- files"
rm -rf "${deploy_root:?}/$p"
rm -f "$backups/$p".*
for f in "$metrics/backup-dump.prom" "$metrics/backup-restore-test.prom"; do
  if [ -f "$f" ]; then
    sed -i "/compose_project=\"$p\"/d" "$f"
  fi
done
rm -f "/run/lock/platform-deploy-$p.lock"
echo "deploy folder: $(ls -d "$deploy_root/$p" 2> /dev/null || echo gone)"
echo "backup state files left: $(ls "$backups" | grep -c "^$p\." || true)"
echo "backup metric lines left: $(cat "$metrics"/backup-*.prom 2> /dev/null | grep -c "compose_project=\"$p\"" || true)"

echo "--- room"
free -m | awk 'NR == 2 { print "memory available MB: " $7 }'
df -h --output=target,avail /var/lib/containerd | tail -n +2
```

### 3. Remove it from Kafka

It runs the broker's own command-line tools in a throwaway container of the broker's image, on the network `zigordev`, as the user `setup`, whose password it reads from the broker and never prints. The tools never run inside the broker, whose memory limit leaves no room for a second Java process. It deletes the user's consumer groups, trying for a minute while a group still has members, then every rule on notifications' four topics for the user and on its groups, those topics, and last the user. Run twice, it changes nothing the second time.

```bash
set -uo pipefail

p="${RETIRE_PROJECT:-}"
user="${RETIRE_KAFKA_USER:-$p-api}"
if ! [[ "$p" =~ ^[a-z][a-z0-9-]*$ && "$user" =~ ^[a-z][a-z0-9-]*$ ]] ||
  [[ "$p" == platform || "$p" == notifications || "$user" == notifications-api || "$user" == admin || "$user" == setup ]]; then
  echo "RETIRE_PROJECT must name one product, and RETIRE_KAFKA_USER its own Kafka user" >&2
  exit 1
fi
echo "time: $(date -u +%H:%M:%SZ), kafka user $user"
broker="$(docker ps -q --filter label=com.docker.compose.project=platform --filter label=com.docker.compose.service=kafka)"
if [ -z "$broker" ]; then
  echo "stopped: no Kafka broker runs here"
  exit 1
fi
image="$(docker inspect --format '{{.Image}}' "$broker")"
docker exec "$broker" sh -c 'printf "%s\n" "$KAFKA_SETUP_PASSWORD"' |
  docker run --rm -i --name "zigordev-probe-retire-$p" --network zigordev --user 1000:1000 \
    --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true --memory 512m --cpus 1 \
    -e KAFKA_HEAP_OPTS='-Xms64m -Xmx256m' -e KAFKA_JVM_PERFORMANCE_OPTS='-XX:TieredStopAtLevel=1 -XX:+UseSerialGC' \
    -e "RETIRE_KAFKA_USER=$user" --entrypoint bash "$image" -c '
      set -euo pipefail
      read -r pw
      printf "%s\n" "security.protocol=SASL_PLAINTEXT" "sasl.mechanism=SCRAM-SHA-512" \
        "sasl.jaas.config=org.apache.kafka.common.security.scram.ScramLoginModule required username=\"setup\" password=\"$pw\";" \
        > /tmp/setup.properties
      unset pw
      bin=/opt/kafka/bin
      s=(--bootstrap-server kafka:9092 --command-config /tmp/setup.properties)
      u="$RETIRE_KAFKA_USER"
      echo "--- groups"
      for try in 1 2 3 4 5 6 7; do
        groups="$("$bin/kafka-consumer-groups.sh" "${s[@]}" --list | grep "^$u\." || true)"
        if [ -z "$groups" ]; then
          break
        fi
        if [ "$try" -eq 7 ]; then
          echo "these groups still have members: $groups"
          exit 1
        fi
        for group in $groups; do
          "$bin/kafka-consumer-groups.sh" "${s[@]}" --delete --group "$group" || true
        done
        sleep 10
      done
      echo "--- rules"
      "$bin/kafka-acls.sh" "${s[@]}" --remove --force --resource-pattern-type literal \
        --topic "notifications.requests.$u" --topic "notifications.requests.$u.dead-letter" \
        --topic "notifications.outcomes.$u" --topic "notifications.outcomes.$u.dead-letter"
      "$bin/kafka-acls.sh" "${s[@]}" --remove --force --resource-pattern-type prefixed --group "$u."
      echo "--- topics"
      "$bin/kafka-topics.sh" "${s[@]}" --delete --if-exists --topic "notifications\\.(requests|outcomes)\\.$u(\\.dead-letter)?"
      echo "--- user"
      described="$("$bin/kafka-configs.sh" "${s[@]}" --describe --entity-type users --entity-name "$u")"
      if [[ "$described" == *SCRAM-SHA-512* ]]; then
        "$bin/kafka-configs.sh" "${s[@]}" --alter --entity-type users --entity-name "$u" --delete-config SCRAM-SHA-512
      fi
      echo "--- left"
      sleep 5
      echo "topics: $("$bin/kafka-topics.sh" "${s[@]}" --list | grep -c -F "$u" || true)"
      echo "rules: $("$bin/kafka-acls.sh" "${s[@]}" --list | grep -c -F "$u" || true)"
      echo "groups: $("$bin/kafka-consumer-groups.sh" "${s[@]}" --list | grep -c -F "$u" || true)"
      echo "users: $("$bin/kafka-configs.sh" "${s[@]}" --describe --entity-type users | grep -c -F "$u" || true)"
      echo "other topics still there: $("$bin/kafka-topics.sh" "${s[@]}" --list | grep -c -v -F "$u" || true)"
    '
code=$?
docker rm -f "zigordev-probe-retire-$p" > /dev/null 2>&1 || true
echo "probe exit: $code"
exit "$code"
```
