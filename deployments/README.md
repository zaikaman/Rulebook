# Workflow V2 deployment records

The JSON files here record the current factories: their deployment transactions, addresses,
deployers, source commits, and explorer links. For each deployment-script run, the commit
identifies the source that reproduces the creation bytecode with the pinned compiler and
libraries. Records come from successful Foundry broadcast receipts.

Reactive's Lasna system contract and the Unichain Sepolia / Base Sepolia callback proxies are network services.
Their entries identify the network and explorer, and the provider maintains their source and
deployment history.

When deploying again, compare the ignored `*.pending.json` address draft with the successful
receipts in Foundry's `contracts/broadcast/` directory. Replace the affected entries with the
confirmed transaction hash, block, timestamp and exact source commit. Keep private keys and
credential-bearing RPC URLs outside these files.

An entry with `"source": "working-tree"` and `"dirty": true` was deployed from uncommitted
sources. Its bytecode hashes still identify exactly what is running, but `commit` is only the
base revision. Replace `source` and `dirty` with `"commit"` once a commit contains that exact
source, and redeploy from the commit when reproducible evidence is required.

The backend, frontend, and release job use separate Testnet and Mainnet deployment records.

- **Testnet** covers Reactive Lasna, Unichain Sepolia, and Base Sepolia. [Factories](./workflows-v2.json) · [Smoke receipts](./workflows-v2-smoke.json) · [Published run proofs](./workflows-v2-testnet-proofs.json)
- **Mainnet** covers Reactive Mainnet, Unichain, and Base. [Factories](./workflows-v2-mainnet.json) · [Smoke receipts](./workflows-v2-mainnet-smoke.json) · [Published run proofs](./workflows-v2-mainnet-proofs.json)

CI checks both factory records against compiled artifacts and requires the Base factory in each environment. The deployment job also checks the live contracts. Use `npm run verify:evidence` to recheck the recorded Mainnet and Testnet runs through public RPCs.

Run `npm run check:verified` to recheck deployed source matches on Sourcify. This check requires no API key. [Contract verification helper](../scripts/verify-contracts-v2.mjs)

The November 28 Testnet smoke runner exited with code `1`. The published evidence was reconciled from the on-chain receipts. The exit code records the runner process, and the receipt status records each transaction outcome.

## Deploy and verify a testnet candidate

1. From a clean commit that passed CI, deploy with `npm run deploy:workflows -- --stage --base`.
   This writes the local `workflows-v2.pending.json` candidate without changing the active record.
2. Run `node scripts/deploy-workflows-v2.mjs --check --stage --require-artifacts --base`. The strict
   check verifies the factory and implementation configuration and bytecode, including the Agent
   React and feedback modules and the Vault settlement module.
3. Build the shared package with `npm run build -w packages/shared`, then run
   `npx tsx scripts/smoke-workflows-v2.ts --stage --chains all`. Set `SMOKE_PAYER_PRIVATE_KEY`
   to a second wallet with gas and at least 1.80 USDC on each settlement chain. The smoke script
   writes `workflows-v2-smoke.pending.json`.
4. Promote with `npm run deploy:workflows -- --promote-stage` after the staged checks pass.
   Include the updated records in the coordinated application release. Keep activations disabled
   during a factory cutover until the app and indexer use the verified records.

## Deploy and verify a mainnet candidate

Use a dedicated `MAINNET_DEPLOYER_PRIVATE_KEY` with native gas on Reactive Mainnet, Unichain, and Base. The live smoke uses real funds and a separate payer configured with `MAINNET_SMOKE_PAYER_PRIVATE_KEY`. See the smoke script for the funding requirements. [Live smoke script](../scripts/smoke-workflows-v2.ts)

1. Deploy the candidate with `npm run deploy:workflows:mainnet -- --stage --base`.
2. Verify the staged record with `npm run check:deployments:mainnet -- --stage --require-artifacts --base`.
3. Build the shared package with `npm run build -w packages/shared`. Run `npx tsx scripts/smoke-workflows-v2.ts --mainnet --confirm-mainnet --stage --chains all` to write `workflows-v2-mainnet-smoke.pending.json`.
4. Promote the verified pair with `npm run deploy:workflows:mainnet -- --promote-stage`. Include the resulting factory and smoke records in the coordinated application release. [Production release](../docs/runbooks/production-release.md)

## Migrating wallets from the legacy deployment

The legacy Lasna Agent factory creates immutable clones. The legacy Unichain and Base
Sepolia factories create Vaults directly. Owners need a new Agent and new Vaults to adopt the
upgradeable release. The legacy addresses remain accessible on-chain.

1. Keep the legacy factory records available during migration. For each wallet, revoke the
   Vault authorizations, then disable the Agent workflows. Confirm both transactions before
   moving principal. Revoke old token allowances and withdraw assets and direct native balances
   through the legacy contracts. Prepaid Reactive credits stay attached to the legacy addresses.
2. Create and link a fresh Agent and Vaults with the same wallet on the active deployment.
   Fund the new addresses and authorize the desired workflows. Review lifetime, spending limits,
   and beneficiaries when signing. Marketplace listings and run history remain associated with
   their original deployment.

## Upgrading an existing proxy release

Review storage layout across the Agent, Vault, and their delegatecall modules. The factory
admin uses `approveImplementation(implementation, makeCurrent)` to approve an implementation
and optionally make it the default for new accounts. An existing proxy upgrades when its own
wallet owner calls `upgradeToAndCall` with the approved implementation. Upgrade the settlement
Vaults before enabling Agent features that use their feedback events. Existing
subscriptions are removed using the exact filters that were installed. If an
upgrade changes the desired filters, call `refreshWorkflowFilters(workflow)`
as the Agent owner after upgrading each active workflow. This preserves its
authorization epoch, waiting payments, and budget. For a proxy from a build
before filter snapshots, refresh while the original factory's validator can
still reconstruct the installed filters.

If a Vault was created with the wrong Agent, its owner can call
`rebindAgent(correctAgent)` on the settlement chain. Confirm the address against
the active Agent factory before signing. Rebinding keeps the Vault address,
balances, and prepaid credits and invalidates its existing workflow
authorizations. Disable any old Agent workflows you control and authorize the
desired workflows again with higher epochs before enabling them.
