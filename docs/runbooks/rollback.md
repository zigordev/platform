# Rollbacks

A deploy that fails puts the version before back by itself, so the product keeps serving and no request fails. toolkit's handbook sets that target for the platform, and the drill on this page checks it.

## How a deploy rolls back by itself

The version before comes back at one of two moments.

1. **On the host.** The host rolls each app out with docker-rollout, which starts the new container beside the old one and waits for its health check. When the new container does not pass it, the host puts the version before back itself, and answers `result=failed reason=health restored=<commit>`.
2. **From outside.** Once the host answers `result=deployed`, toolkit's deploy workflow asks the product's public `health-url` every 5 seconds which version answers. When no answer names the new commit within 120 seconds, the workflow sends the command `rollback` to the host.

For `rollback`, `platform-deploy` checks that the commit it rolls back is the one that runs, and reads the version before from the record `/platform/deploy/<target>`. It verifies that version's images again and rolls each app back with docker-rollout, so both versions serve for a moment and no request is dropped. Then it records the version before as the one that runs. Its last line is `platform-deploy: result=rolled-back target=<target> commit=<the version that serves again> from=<the commit rolled back>`. The run ends red, and GitHub emails the owner, as [A deploy failed](deploy-failed.md) says.

A rollback goes back one version only. The record then holds no version before, so a second `rollback` is refused with `no-previous`.

A rollback runs no job, so the migration of the new version stays, and the version before runs on the migrated database. That works because every change to a database comes in steps that the version before can live with, as [toolkit's handbook](https://github.com/zigordev/toolkit/blob/main/docs/handbook/data.md) says.

## Roll back by hand

Revert the merge on `main` in a pull request. Its deploy brings the old code back as a new commit, through every check of a normal deploy, so `main` and the host stay in step. The drill's second pull request does the same.

When the pipeline itself cannot run, the owner can send `rollback` from the laptop. It needs the commit that runs, which the product's `/health` names as `version`. A session never sends it without the owner's yes, and this way has not been tried yet.

```bash
aws ssm send-command --profile platform-ops --region eu-west-1 \
  --document-name platform-deploy-<target> \
  --targets Key=tag:Name,Values=platform-host \
  --parameters '{"action":["rollback"],"commit":["<the commit that runs>"],"images":[""]}'
```

The AWS console shows the host's output under Systems Manager, then Run Command, then Command history. Its last line is the result.

## Test it

This is the drill of step 7.1. It takes about 20 minutes, and each of its two merges waits for the owner's word.

1. Pick a live product with a database, whose record holds a version before: one that has deployed at least twice. Open its `/health` and note `version`.
2. Look at the product's last run on `main`. It has to be green, so that the drill's red run is the only red one.
3. In a pull request, point the deploy job's `health-url` in the product's `.github/workflows/ci.yml` at another product's `/health`, such as `https://notifications.zigordev.com/health`. That address names another commit, so the check can never pass. Change nothing else, so the version that serves for two minutes works like the one before.
4. Start a probe on the laptop. It asks the product's own `/health` once a second for an hour, and writes the time, the answer's code, its `status` and its `version`:

   ```bash
   for i in $(seq 3600); do
     rm -f answer.json
     code="$(curl --silent --max-time 5 --output answer.json --write-out '%{http_code}' https://<product>.zigordev.com/health)"
     echo "$(date -u +%T) $code $(jq -r '.status + " " + .version[0:7]' answer.json 2>/dev/null)"
     sleep 1
   done > probe.txt
   ```

5. Merge the pull request. About 3 minutes later the probe shows both versions answering in turn, while the old container drains, and then only the new one. 120 seconds after that the workflow sends `rollback`, and the probe shows both again, then only the version before. The deploy job ends red. Its summary has a row "Rollback", and its log the host's answer `result=rolled-back`.
6. Open a second pull request that puts `health-url` back, and merge it once its check is green. Its deploy must end green.
7. Stop the probe. `grep -c -v ' 200 ' probe.txt` counts the answers that failed, `grep -c ' degraded ' probe.txt` the ones in which an optional part was down, and `awk '$4 != last { print; last = $4 }' probe.txt` shows when the version changed. A new container can answer `degraded` in its first second, while its Kafka consumer joins its group, as in the first run below. In Grafana Cloud, Alerting's History, tab Notifications, shows whether anything went to `wake` or `quiet`. Then run `{service_name="<app>"} | json | level=~"warn|error|fatal"` in Explore over the drill's time.
8. Add a line to "Last runs" below.

## Last runs

| Date       | Product       | Rollback                                                                                                                                    | Failed requests                                                                                     | Notes                                                                                                                                                                                                                                                                                                                                                        |
| ---------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-11 | notifications | `982783b` back to `9f62075`. The workflow sent `rollback` 120 s after the host's `deployed`, and the host answered `rolled-back` 51 s later | None of 1,097 answers, from before the first merge until after the deploy that put the address back | Both versions answered in turn for 25 s on the way in, 24 s on the way back and 21 s on the way forward. One answer, the restored container's first, said `degraded` while its Kafka consumer joined. No alert reached `wake` or `quiet`. Sigstore refused the attestation of the images of notifications#66 and #68, and a re-run of #68's jobs got through |
