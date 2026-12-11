# 0039. The pipeline hides the Grafana stack's id, which it reads from Parameter Store

- Status: accepted
- Date: 2026-12-11
- Supersedes: none

## Context

[Record 0016](0016-the-code-makes-grafanas-tokens-from-the-owners-one-token.md) keeps the Grafana stack's numeric id out of public view, because it works like an account number: the code marks it sensitive, and the pipeline plans with `-concise`. The repo and its run logs are public, and the id is in no file and no commit of it.

The apply ran without `-concise` until #142, on 2026-12-11. Until then, the log of every apply printed the id twice: in the progress lines of `data.grafana_cloud_stack.main` and of `grafana_synthetic_monitoring_installation.main`, the outside checks' installation, whose own id holds the stack's id.

`-concise` hides progress lines only. A diff always shows the id of a resource that it changes or replaces, and no code can mark a resource's id sensitive. Raising `local.rotation` in `infra/grafana-cloud`, which makes new Grafana tokens, changes the installation too, because its key is one of those tokens. So the first rotation, or any other change to the installation, would print the stack's id in that pull request's plan summary and in the apply's log. On 2026-12-11 `local.rotation` is still 1.

`infra/run.sh` already hides the AWS account number, which it gets from the secret `AWS_ACCOUNT_ID` ([record 0007](0007-the-aws-account-number-lives-in-a-github-secret.md)), and every access key id. The stack's id is already in Parameter Store, as the plain String `/platform/GRAFANA_STACK_ID` that `infra/grafana-cloud` writes, and every job that runs the script signs in to AWS first.

A company keeps such a value in its build system's list of secrets, which hides it in every log line, or keeps its build logs private.

## Decision

- `infra/run.sh` reads `/platform/GRAFANA_STACK_ID` before it plans, checks for drift or applies, and replaces the id with `<stack id>` in everything it prints and in every summary it writes, as it replaces the account number.
- In GitHub it also asks GitHub to hide the id in every later line of the log, with `::add-mask::`.
- It reads with `GetParameters`, which answers a missing name without an error, so the script decides on the exit code alone. When the parameter does not exist yet, as in a new account, it plans and applies as before. When it cannot read the parameter, or the value is not a number, it stops before any plan or apply and says why, without printing the value.
- The owner chose this on 2026-12-11.

## Consequences

- A change to the installation, a rotation of Grafana's tokens included, shows `<stack id>` in public instead of the id.
- Every plan, drift check and apply now needs `ssm:GetParameters` on that parameter. The read-only role has it through AWS's `ReadOnlyAccess`, and the apply role through `AdministratorAccess`. When the read fails, the run fails, and its error names the parameter.
- A number in a log that happens to match the id is hidden too.
- The logs and summaries of earlier runs still hold the id. Deleting them is the owner's call.

## Alternatives considered

- **A repository secret, as for the account number.** GitHub would hide it in every line by itself, and the code change would be the smallest. But the owner would set it by hand and keep it equal to Grafana's, while Parameter Store already holds it and changes with the stack.
- **Nothing until a rotation is due.** No work now. But an urgent rotation, for example after a leak, would print the id in public, and those logs would then need deleting.
