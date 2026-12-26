# A budget is nearly spent

## What it means

An app has spent more than 80% of one of its monthly budgets. The alert names the app and the budget.

The app still works. When a budget is spent in full, only the part that spends it stops, until the month ends. Today one app has a budget: `cv-api`, whose budget `ask` pays for the questions that the CV's Ask sends to Claude. It is 5 US dollars a calendar month, counted in UTC. Once it is spent, Ask answers that it takes no more questions this month, and starts again on the 1st at 00:00 UTC. The rest of the CV keeps working.

The alert is quiet: a push without a sound, and an email. While the share stays above 80%, it comes back every 4 hours.

Each budget is a gauge of the app's own, named `<product>.<area>.budget_spent`, from 0 when nothing is spent to 1 when the budget is spent. Its attribute `budget` names the budget. The alert reads every gauge whose name ends in `_budget_spent`, so a new budget needs no change here.

## How to check

1. Open the alert's panel, "Share of each monthly budget spent", on the App dashboard, with the app already picked. It shows when the share climbed, and how fast.
2. For Ask, open the App dashboard for `cv-api` and look at "Events", in the row Logs and events. Many `question.answered` events in a short time mean many questions. `question.budget_spent` events mean the budget is spent, and visitors were turned away.
3. In Grafana's Explore, pick Loki and run `{service_name="cv-api"} | json | event="question.answered"`. Each line holds what that answer cost, as `costUsd`, and the month's spending so far, as `monthUsd`. No line holds the question or the answer.
4. Each visitor may ask 6 questions an hour and 15 a day. A climb that the limit did not stop means many visitors, not one.

## How to fix

| What you found                                       | What to do                                                                                                                                                                                                     |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Real visitors ask many questions                     | Nothing is broken. To keep Ask answering, raise the budget: that is the owner's decision, because it is money. See the next row                                                                                |
| The budget is too small for this month               | A pull request in `cv` sets `ASK_MONTHLY_BUDGET_USD` for `cv-api` in `compose.production.yaml`, and the next deploy reads it. Keep the spend limit of the Claude Console's workspace `cv` above the new budget |
| One visitor or a bot asks again and again            | The limit per visitor holds them to 15 questions a day. If many addresses ask at once, Ask can be switched off with its flag, `cv-ask`, as the CV's README says                                                |
| Each answer costs more than before                   | Compare `costUsd` with the days before. A new model, a longer CV or a lost cache mark makes each answer dearer. Fix it in `cv`                                                                                 |
| The month is nearly over, and stopping is acceptable | Nothing to do. Ask starts again on the 1st                                                                                                                                                                     |
| The limit of 80% is wrong                            | Change `budgetShareAllowed` in `observability/src/alerts.ts`, through a pull request that says why                                                                                                             |
