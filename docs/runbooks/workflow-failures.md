# Workflow failures and limits

Open **Workflow health** for the current state and **Activity → Public proof** for a specific run. The Reactive dispatch shows that a callback was requested. The settlement-chain receipt and Vault `Outcome` show what happened to the run.

## Credit runs out mid-schedule

**What you see.** Workflow health shows **Watching fees due** or **Execution fees due** when the corresponding balance has unpaid fees. When watching stops, a missed tick may leave no Activity entry. An already dispatched run can show **Callback pending**, then **Last run unconfirmed** if its deadline passes without a recorded outcome.

**What to do.** Use **Add watching credit** or **Add execution credit** from Workflow health. Watching credit funds the Agent on Reactive with lREACT on Lasna or REACT on Mainnet. Execution credit funds the Vault's callback reserve with ETH on the settlement chain. Clear any outstanding fees and check the next eligible tick. Scheduled runs do not backfill every missed interval. Check any pending run's settlement receipt before sending a replacement transfer or swap. [Funding and reserves](../workflows.md) · [Optional low-credit alerts](telegram-notifications.md)

## Price feed goes stale

**What you see.** Without a fresh qualifying pool update, a price-triggered workflow can stay in **Watching for the next trigger** with no new run. If a dispatched price observation is too old at settlement, the Vault records **Skipped** with the reason “The workflow received a stale price observation.” An unavailable or stale Chainlink oracle can produce **Failed** with its own reason. The rejected run moves no Vault funds.

**What to do.** Check the reason in **Run details** and verify that the configured origin pool and settlement-chain oracle are updating. Wait for fresh data and check the next eligible evaluation. A failed crossing may be retried on a fresh pool log after its cooldown. [Price crossing and settlement behavior](../workflows.md)

## Workflow expiry is reached

**What you see.** Workflow health shows **Expired** when the signed workflow expiry passes. The Agent retires the workflow when it next processes it after expiry, and the Vault rejects late settlement. Past runs remain in Activity. An individual callback also has its own deadline, so **Last run unconfirmed** can appear while the workflow itself is still active.

**What to do.** To continue, choose **Edit expiry**, set a new date, and complete both activation steps. To stop, leave the workflow expired. Open any in-flight run to check its destination receipt before replacing the action.

## Pausing is unfinished

**Still watching on Lasna** or **Still watching on Reactive Mainnet** means the Vault's spending authorization has been revoked and the Agent is still watching for triggers. Choose **Finish pausing** to stop it from using watching credit.

## An RPC endpoint is down

**What you see.** An app or indexer RPC outage can leave balances unavailable, delay Activity and proof updates, or prevent a wallet action from being submitted or confirmed in the app. On-chain execution can continue during an app RPC outage, so a missing row or pending label alone cannot tell you whether a transfer or swap happened.

**What to do.** If you have a transaction hash, check it and the Vault's outcome in the relevant chain explorer or through a healthy RPC endpoint before submitting again. Refresh the workflow after service returns. If Activity still lags, the operator should check the affected chain's RPC configuration, indexer logs, and whether its cursor advances after recovery. [Production release and recovery](production-release.md)

## A sweep is queued or the queue is full

**What you see.** A sweep that waits for budget can appear in **Sweep queue activity** before the Agent dispatches a callback. **Queue full · no retry scheduled** means the payment arrived when the Agent had no free queue slot. The payment stays in the Vault unless another action moves it.

**What to do.** Check the live **Sweep queue** count and weekly budget in **Workflow health**. For a queued payment, check the original event and the eventual retry in Activity before moving funds. Raising the limit or waiting for the reset can release queued entries. An event rejected by the full queue has no scheduled retry. [Weekly budget recovery](weekly-budgets.md)

## A callback reverts

**What you see.** If the Vault catches a settlement error, it rolls back the run's actions and records **Failed** or **Skipped** with a reason. If the entire callback transaction reverts, there is no Vault `Outcome` from that transaction. Activity can show **Pending**, then **Expired** once the deadline passes without an indexed outcome. Workflow health calls this **Last run unconfirmed**.

**What to do.** Open **Run details → Public proof** and check the Reactive dispatch and settlement-chain evidence. Fix the reported cause, such as insufficient Vault funds or refill allowance, or wait for market conditions to recover after a slippage failure. For a reverted callback or missing receipt, check execution credit and whether a later attempt settled before taking any manual action. An automatic retry depends on the failure and trigger. [Weekly budget retry behavior](weekly-budgets.md)

## Operating limits

- **Gas estimates.** Runway uses assumed gas usage of **200,000 gas per watching check** and **350,000 gas per execution**, priced at the current gas quote. Actual fees depend on the network and the work the run performs. Use the transaction receipts for recorded gas usage. [Estimate calculation](../../packages/shared/src/feeCredit.ts)
- **Runway display.** Estimates above **1,000 runs** display as **1,000+ runs**. Workflows owned by the same wallet share credit on the same Agent or Vault, so the display is a planning estimate for that reserve.
- **Operating experience.** The system has been tested with **one operator**. Multi-operator handoffs and coordinated incident response remain untested. [Recorded deployment and run evidence](../submission-evidence.md)
