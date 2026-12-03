<div align="center">

# Rulebook

**Save from irregular income every time you get paid.**

Build personal, wallet-authorized automations on a visual canvas without writing Solidity. Set the rule, recipient, and spending limits, then approve them with your wallet. Reactive Omni watches for payments and triggers your Vault. An active rule can keep running after you close the app or if Rulebook’s API goes offline.

**Reactive Omni Buildathon · Set It and Forget It · November 5–December 5, 2026**

[Inspect live demo](https://rulebook-chi.vercel.app/runs/0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca?network=mainnet) · [Watch the Buildathon demo on YouTube](https://www.youtube.com/watch?v=nt2Qpk1_H1Q) · [Follow the judge walkthrough](#judge-walkthrough) · [Deployed contracts](#deployed-contracts)

[![CI](https://github.com/zaikaman/Rulebook/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/zaikaman/Rulebook/actions/workflows/ci.yml)

</div>

## Mainnet proof

A separate payer sent **1.20 USDC** to a Rulebook Vault on Unichain Mainnet. Reactive Omni picked up the transfer, and the Vault automatically sent **0.20 USDC** to the configured savings recipient.

[Incoming payment on Unichain](https://uniscan.xyz/tx/0x3ef8d3f6b9f857b349e655b2e615a286658b33ec8820ea6a49f2b10ad49ec838) → [Agent dispatch on Reactive Mainnet](https://reactscan.net/tx/0xbedbe8c898b1bf4a824eb39b32e3f390ebbcb0f1b237b025e08464b13dc156c5) → [Vault callback and payout on Unichain](https://uniscan.xyz/tx/0x63737868a22d14643c94953666ad2bf90f3d4b25594f231f9814c57c52a02bc7)

Match the origin transaction and log index to the Agent's `Dispatched` event, then match its run ID to the Vault's confirmed `Outcome`. The USDC `Transfer` in the callback receipt records the payout. Run ID `0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca`. [Deployed Agent](https://reactscan.net/address/0x68F69958dadd623D451aa7F0E3039a212Da3f275) · [Deployed Vault](https://uniscan.xyz/address/0xbb09d647Ebc2BC104E6E550122C489C4531a7bF0) · [Full evidence record](docs/submission-evidence.md#mainnet-income-sweep)

Run `npm run verify:evidence` after `npm ci` to recheck the seven published Mainnet runs and six recorded Testnet runs through public RPCs without a wallet or API key. [Receipt verifier](#verify-the-mainnet-and-testnet-receipts)

## Core workflows run without Rulebook’s backend

When the API is unreachable, the browser reads your Agent and Vault directly over public RPCs. You can open and edit workflows, pause them, update weekly budgets, top up credits, and withdraw Vault funds. You can also copy a published Marketplace workflow and open a public run proof from bundled records or chain receipts. [Reproduce the outage test](#verify-operation-without-the-backend)

The backend provides indexed Activity, cloud archive tags, Marketplace descriptions and run counts, Rulewright, Bookkeeper, and Telegram notifications. During an outage, those features are unavailable. If a chain endpoint is rate-limited, **Network endpoints** in the workspace lets you select a different HTTPS RPC.

## Judge walkthrough

Start with the confirmed **1.20 USDC → 0.20 USDC** income sweep on Unichain Mainnet. From the proof, follow **Try the income sweep** to open the Testnet recipe or **See the second branch on Testnet** to compare the smaller payout. You can inspect receipts and try the simulator without a wallet. [Inspect live demo](https://rulebook-chi.vercel.app/runs/0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca?network=mainnet) · [Video walkthrough](docs/demo/README.md)

1. Choose **New workflow → Income sweep** on **Unichain Sepolia**. Set the minimum payment to **1 USDC** and the payout to **0.20 USDC**. Set the smaller payment threshold to **0.25 USDC** and its payout to **0.05 USDC**. Enter a recipient address you control and choose **Open in builder**. [Testnet builder](https://rulebook-chi.vercel.app/workflows/new?network=testnet)
2. Open **Test** in the builder inspector. Try **1.20 USDC** to see the **0.20 USDC** payout, **0.60 USDC** to see the **0.05 USDC** payout, and **0.10 USDC** to see no dispatch. Watch the canvas highlight the path for each payment. [Simulator](#test-this-workflow)
3. Set a **1 USDC** weekly budget in **Workflow settings**. Open **Review workflow** and check the recipient, settlement network, **0.20 USDC** per-run cap, and weekly budget. [Approval review screenshot](docs/demo/stills/approval-review.webp)

To run the sweep yourself, connect a wallet and follow the testnet funding and authorization guide. [Run your first income sweep](docs/workflows.md#run-your-first-income-sweep)

<p align="center"><img src="docs/demo/stills/income-sweep-canvas.webp" alt="Rulebook income sweep canvas showing amount-based branches for a Vault payment." width="100%"></p>

## Leave the rule running

A live Base Sepolia event was queued on Lasna, dispatched later, and settled on Unichain Sepolia. [Follow the four recovery receipts](docs/submission-evidence.md#queued-testnet-event-that-later-settled)

- **Stay within a weekly budget.** The Vault checks the remaining budget when the callback settles. If two payments arrive close together and the first uses up the budget, the Agent can retry the skipped payment when budget becomes available. The original payment can settle only once. [Automated budget race test](#recovery-case-weekly-budget-race)
- **See when it needs attention.** Workflow health shows when watching or callback credit runs low and links to the relevant top-up. Telegram can send private low-credit notices. [Workflow health](#workflow-health-budgets-and-lifecycle) · [Telegram guide](docs/runbooks/telegram-notifications.md)
- **Stop on your terms.** Pause revokes Vault authorization before turning off watching. This blocks payouts from callbacks still in flight when the revocation takes effect. You can withdraw unused Vault funds. [Authorization and custody](#authorization-and-custody)

## Rulebook features

### Visual builder and recipes

Build from scratch with the trigger, check, and action library, or start from one of 13 recipes. A check creates **Yes** and **Otherwise** paths. Each path can combine up to three checks and three ordered actions, with up to 15 nodes in the program. [Open the testnet builder](https://rulebook-chi.vercel.app/workflows/new?network=testnet) · [Workflow guide](docs/workflows.md)

| Recipe category              | Available workflows                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| Payments                     | Income sweep, recurring transfer, balance refill                                            |
| Trading                      | Scheduled buy, buy more on a dip, limit buy, take profit, trailing stop, price-band trading |
| Monitoring and wallet safety | Large-transfer alert, price alert, price-range alert, inactivity payout                     |

Price recipes can read the selected network’s WETH/USDC pool price and use presets relative to spot to fill a threshold. The review shows the resulting rules, recipient, settlement network, spending limits, and expiry before signing. [Pool price helper](frontend/src/workflows/PoolPriceAssist.tsx)

### Rulewright

Choose **Draft with Rulewright** and describe what you want to automate. For example, ask it to send 0.20 USDC to savings after an eligible payment of at least 1 USDC. Rulewright can ask follow-up questions before showing a draft. Choose **Apply to canvas** to edit it in the builder. The owner reviews and signs separately to activate it. [Rulewright dialog](frontend/src/workflows/RulewrightDialog.tsx) · [Drafting service](backend/src/rulewright/service.ts)

### Test this workflow

Open **Test** in the builder inspector to preview one trigger or scheduled run. Choose a preset or enter a scenario. The preview shows the path the workflow takes, the resulting actions or reason for a skip, and spending against applicable limits.

With the income sweep above, try **1.20**, **0.60**, and **0.10 USDC** to see the larger payout, smaller payout, and no-dispatch preview. The preview runs locally and sends no transaction. [Simulator source](frontend/src/workflows/WorkflowSimulator.tsx) · [Live execution receipts](#mainnet-proof)

### Bookkeeper

Open Bookkeeper from the workspace to ask about workflow status, Vault balances, watching credit, or recent runs. Try “Why did my last income sweep skip?” Bookkeeper reads contract state or indexed activity as needed and can link to a workflow or run. A gas-free wallet signature scopes access to the owner’s account. Bookkeeper is read-only. [Bookkeeper tools and access](docs/assistant.md)

### Marketplace

Browse published workflows and copy one as an editable draft. The copy preserves the trigger, branches, and per-run caps. It clears payout recipients and leaves weekly budgets blank so you can set your own before testing and authorizing it with your wallet. [Browse the testnet Marketplace](https://rulebook-chi.vercel.app/marketplace?network=testnet) · [Publishing and copying](docs/workflows.md#marketplace)

### Account, Vaults, and workflow costs

You can draft before connecting a wallet. At activation, setup guides you through creating an Agent and linking a Vault, then returns you to review. Testnet uses Lasna with Unichain Sepolia and Base Sepolia. Mainnet uses Reactive Mainnet with Unichain and Base. Supported triggers can watch an origin chain separately from the settlement chain. [Onboarding flow](frontend/e2e/workflow-onboarding-v2.spec.ts) · [Deployed contracts](#deployed-contracts)

**Account & Vault** shows the USDC or WETH available for actions separately from the credits used to watch events and deliver callbacks. Owners can deposit and withdraw Vault principal. **Workflow costs** shows suggested reserves and network gas quotes. A balance refill can pull USDC from the owner’s wallet within the approved allowance, per-run cap, and actual shortfall. [Workflow costs](https://rulebook-chi.vercel.app/cost?network=testnet) · [Funding and refill behavior](docs/workflows.md)

### Workflow health, budgets, and lifecycle

The workspace explains whether a workflow is watching, waiting on a callback, short of funds or credit, or blocked by its budget. When there is a fix, the health view links to the relevant control. The budget panel shows spent and remaining amounts, plus the next reset. Owners can adjust the weekly USDC and WETH limits independently of the workflow’s schedule. [Workflow health](frontend/src/workflows/WorkflowHealth.tsx) · [Weekly budget guide](docs/runbooks/weekly-budgets.md)

Owners can pause, resume, or edit a workflow. Archiving prompts the owner to revoke authorization and disable watching if either is still active. Archived workflows keep their run history. Restoring a paused workflow puts it back in the workspace for a separate resume. [Archive and restore](docs/workflows.md#archive-and-restore-workflows)

See what happens when credit runs out, prices go stale, a workflow expires, an RPC goes down, or a callback reverts. [Workflow failures and limits](docs/runbooks/workflow-failures.md)

### Inactivity payout and check-in

Set a fixed recipient and amount for an inactivity payout. Reactive watches for qualifying owner activity on supported chains. A pending payout has a 24-hour grace period and a final ten-minute confirmation window. The owner can use **Check in** on the Vault to clear it directly. [Inactivity behavior](docs/workflows.md)

### Activity, public proof, and Telegram

**Activity** shows run outcomes and **Run details** highlights the evaluated path on the canvas. **Sweep queue activity** shows payments queued for budget and events dropped when the queue was full. **Workflow proof** lets anyone look up a run and follow its origin, Reactive dispatch, and Vault outcome without connecting a wallet. When receipt data is available, the proof shows gas costs, timing, and the actual payout and recipient for confirmed sends. [Find a workflow proof](https://rulebook-chi.vercel.app/proof?network=testnet) · [Workflow activity guide](docs/workflows.md)

Pair Telegram in **Account & Vault** for private low-credit notices, workflow updates, and actions such as an inactivity check-in. Workflow updates have per-workflow delivery preferences. [Telegram guide](docs/runbooks/telegram-notifications.md)

### Read-only demo account

When demo mode is configured, choose **Inspect demo account** on the testnet workflow list without connecting a wallet. You can inspect the sample workflow’s health, budget, Vault balances, and run proof. The configured demo also offers separate sessions for drafting with Rulewright and asking Bookkeeper about the demo account. [Open testnet workflows](https://rulebook-chi.vercel.app/workflows?network=testnet) · [Demo browser coverage](frontend/e2e/demo-mode.spec.ts)

## What the evidence covers

| Behavior                                       | Evidence type and environment                          | Observed or asserted outcome                                                                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Income sweep from a separate payer             | Live · Unichain Mainnet and Reactive Mainnet           | 1.20 USDC in, 0.20 USDC paid to the configured recipient. [Featured receipts](#mainnet-proof)                                                                                                                         |
| Both sweep branches and scheduled buys         | Live · Unichain and Base Mainnet with Reactive Mainnet | Six release runs cover both payout branches and a scheduled USDC-to-WETH buy on each settlement network. [Release receipts](docs/submission-evidence.md#mainnet-release-receipt-trails)                               |
| Smaller sweep branch                           | Live · Unichain Sepolia and Lasna                      | A 0.60 test USDC payment followed the smaller branch and paid 0.05 test USDC. [Public proof](https://rulebook-chi.vercel.app/runs/0xfa496fb75cc35521f8bdc9baf81a48ec3553d8a2c60202d889fea014d603f0de?network=testnet) |
| Scheduled buy                                  | Live · Lasna to Base Sepolia                           | A cron tick triggered a swap that spent 0.20 test USDC and received WETH. [Public proof](https://rulebook-chi.vercel.app/runs/0xc2bd27dd53053da6eb65c0379216aa06dc5c9e5332db294a73fc715a10c11477?network=testnet)     |
| Queued event that later settled                | Live · Base Sepolia, Lasna, and Unichain Sepolia       | A 0.01 test USDC transfer queued on Lasna, dispatched seven blocks later, and settled on Unichain Sepolia. [Recovery receipts](docs/submission-evidence.md#queued-testnet-event-that-later-settled)                   |
| Budget rejection, retry, and replay protection | Automated · Foundry integration test                   | A skipped payment can settle after the limit rises. Replaying its callbacks produces no extra payout. [Recovery case](#recovery-case-weekly-budget-race)                                                              |
| Branches and an amount-filtered transfer       | Local preview · Builder simulator                      | The selected canvas path and expected action change with the sample input. [Simulator](#test-this-workflow) · [Browser coverage](frontend/e2e/workflow-simulator-v2.spec.ts)                                          |

The evidence archive contains **14 recorded receipt trails** across mainnet and testnet (7 mainnet runs, 6 testnet smoke runs, and 1 queued-and-settled testnet recovery). [Full receipt index](docs/submission-evidence.md)

## How Reactive Omni fits

```mermaid
flowchart LR
    E["Origin: USDC transfer or cron tick"] --> R["Reactive system delivers the event"]
    R --> A["Rulebook Agent requests a callback"]
    A --> P["Destination callback proxy"]
    P --> V["Vault checks the rule and settles"]
    V -.-> I["Indexer for history"]
    B["Browser via public RPCs"] -.-> A
    B -.-> V
```

| Component                  | Responsibility                                                                                                                                                                                                 | Source                                                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Builder and shared package | Encode the trigger, branches, actions, and per-run caps. The owner authorizes the program on the Vault before enabling it on the Reactive Agent.                                                               | [Recipe implementation](packages/shared/src/workflowV2Recipes.ts) · [Program validation](contracts/src/workflow/v2/WorkflowProgramV2.sol) |
| Reactive Agent             | Subscribe to matching logs and request a callback carrying the origin chain, transaction hash, log index, and observed value. Scheduled rules use `Cron100` to wake up and compare timestamps for eligibility. | [Agent](contracts/src/workflow/v2/WorkflowAgentV2.sol) · [Reaction logic](contracts/src/workflow/v2/WorkflowAgentReactV2.sol)             |
| Destination Vault          | Authenticate the callback proxy and linked Agent, check the authorized program hash and epoch, evaluate the branch, enforce limits, and record the outcome.                                                    | [Vault](contracts/src/workflow/v2/WorkflowVaultV2.sol) · [Settlement](contracts/src/workflow/v2/WorkflowVaultSettlementV2.sol)            |
| Backend                    | Index chain events for Activity, Marketplace metrics, and faster proof lookups. Provide cloud archive tags and off-chain services.                                                                             | [Workflow backend](backend/src/workflows/)                                                                                                |

## Authorization and custody

| Actor          | Role                                                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rulewright     | Proposes an editable draft. The owner reviews it before requesting wallet approval. [Drafting service](backend/src/rulewright/service.ts)                                                                                                                     |
| Bookkeeper     | Reads chain state or indexed data using a wallet-scoped session. [Assistant tools](docs/assistant.md)                                                                                                                                                         |
| Wallet owner   | Authorizes the exact program on the Vault, enables it on the Agent, and controls funding, limits, and revocation. [Workflow guide](docs/workflows.md)                                                                                                         |
| Reactive Agent | Watches subscribed events and sends the approved program’s callback request with the origin event identity. [Reaction logic](contracts/src/workflow/v2/WorkflowAgentReactV2.sol)                                                                              |
| Vault          | Holds principal and authenticates the callback proxy and linked Agent. It checks the program hash and current authorization epoch before enforcing the path and spending limits. [Settlement source](contracts/src/workflow/v2/WorkflowVaultSettlementV2.sol) |
| Indexer        | Correlates dispatch and outcome events for Activity and speeds up proof lookups. [Indexer source](backend/src/workflows/indexerV2.ts)                                                                                                                         |

To pause execution, the owner first revokes Vault authorization, then disables watching on the Agent. The Vault checks authorization at settlement, including for callbacks already in flight. The owner can withdraw Vault principal. Upgrades to the Agent or Vault require the owner to opt in to a factory-approved implementation. [Upgrade design](docs/decisions/0003-opt-in-uups-upgrades.md)

### Recovery case: weekly budget race

A Foundry integration test dispatches two eligible payments before either callback settles. Each would send 1 USDC, and the Vault starts with a 1 USDC weekly limit.

1. The first callback pays 1 USDC and exhausts the limit.
2. The second callback records `SKIPPED`. Once the Vault feedback reaches the Agent, the Agent queues that payment.
3. The owner raises the weekly limit to 2 USDC. The Agent creates a new callback attempt for the same origin event.
4. The retry confirms. The test redelivers both the retry and the original callback and asserts that the recipient ends with 2 USDC across the two original payments.

This case uses controlled delivery in Foundry. A separate test covers retry after the weekly reset. [Integration tests](contracts/test/integration/WorkflowV2.t.sol) · [Weekly budget behavior](docs/runbooks/weekly-budgets.md)

A swap that fails its slippage check records a terminal `FAILED` for that run. An eligible payment or transfer that exceeds its weekly budget records `SKIPPED` and can retry when budget becomes available.

```sh
forge test --root contracts --match-test testBudgetRaceRetriesWithNewAttemptAndSettlesOriginOnlyOnce
```

## Buildathon track fit

| Judging criterion | Evidence in Rulebook                                                                                                                                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Execution         | A payment from a separate wallet completes the origin, dispatch, and callback loop on mainnet. [Three transaction receipts](#mainnet-proof)                                                                                  |
| Integration       | Reactive watches for payment events and dispatches a callback to the authorized Vault, which chooses the branch and enforces the limits. [Reactive Omni integration](#how-reactive-omni-fits)                                |
| Usefulness        | A wallet owner can save from irregular income with a different payout for larger and smaller payments, a weekly budget, and a pause control. [Try the income sweep](#judge-walkthrough)                                      |
| Craft             | A captioned demo, a repeatable walkthrough, and automated tests cover the path from building a rule to inspecting its outcome. [Demo on YouTube](https://www.youtube.com/watch?v=nt2Qpk1_H1Q) · [Test suites](#verification) |

[Official track brief and judging criteria](https://blog.reactive.network/reactive-omni-buildathon-thirty-days-to-find-out-what-one-second-buys/#set-it-and-forget-it)

## Deployed contracts

| Network                    | Contract role | Factory address                                                                                                                            | Factory transaction                                                                                                       | Proof contract                                                                                                                             |
| -------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Reactive Mainnet (`1597`)  | Agent factory | [`0x835e1185187d75d71ff235f1b9f1cf44e82b713f`](https://reactscan.net/address/0x835e1185187d75d71ff235f1b9f1cf44e82b713f)                   | [Creation](https://reactscan.net/tx/0xe1154ebc2b262b5af25940d07994db228ab8c6c109ed9cff8dfe26b5524d7264)                   | [`0x68F69958dadd623D451aa7F0E3039a212Da3f275`](https://reactscan.net/address/0x68F69958dadd623D451aa7F0E3039a212Da3f275)                   |
| Unichain Mainnet (`130`)   | Vault factory | [`0x574bd216f4b19fec19df0d37d5dc399518452000`](https://uniscan.xyz/address/0x574bd216f4b19fec19df0d37d5dc399518452000)                     | [Creation](https://uniscan.xyz/tx/0x926acfa386689821ce9fa0070a3e09ef02cc8a54fbdad3c3d94b0fe0645d705a)                     | [`0xbb09d647Ebc2BC104E6E550122C489C4531a7bF0`](https://uniscan.xyz/address/0xbb09d647Ebc2BC104E6E550122C489C4531a7bF0)                     |
| Base Mainnet (`8453`)      | Vault factory | [`0x4ffaff13393e73e775c2d3160bc8036ba45123d5`](https://basescan.org/address/0x4ffaff13393e73e775c2d3160bc8036ba45123d5)                    | [Creation](https://basescan.org/tx/0x2efc2de62b9a0008b40b76a4726e36e5cb7d23310685e3c4e7ba8b5a6395d8a0)                    | [`0x4DdF336d9c12E390A541F43F2e222953fbb749fe`](https://basescan.org/address/0x4DdF336d9c12E390A541F43F2e222953fbb749fe)                    |
| Reactive Lasna (`5318007`) | Agent factory | [`0xe8779e7c2eef222d8df44191ef1a7993df5778bf`](https://lasna.reactscan.net/address/0xe8779e7c2eef222d8df44191ef1a7993df5778bf)             | [Creation](https://lasna.reactscan.net/tx/0x0fd13fd16bb54f2b1396f4f269cf7315180146c47acce4905b1bfd539d439c22)             | [`0x026B69EBF52aE7F0568B544A41B805bdcfa9746a`](https://lasna.reactscan.net/address/0x026B69EBF52aE7F0568B544A41B805bdcfa9746a)             |
| Unichain Sepolia (`1301`)  | Vault factory | [`0x273f4b5ed558326ac3355a84f5f60e291c7db6d6`](https://unichain-sepolia.blockscout.com/address/0x273f4b5ed558326ac3355a84f5f60e291c7db6d6) | [Creation](https://unichain-sepolia.blockscout.com/tx/0x66fad58a7add12ed3f20e5c04798df752da0e6453177ea24e9ac2df0071926e8) | [`0xb814D7C2246903AAf83767e07EC0660508483c52`](https://unichain-sepolia.blockscout.com/address/0xb814D7C2246903AAf83767e07EC0660508483c52) |
| Base Sepolia (`84532`)     | Vault factory | [`0x5a7c7c075a0cc782c5f6167f2344e83b00937851`](https://base-sepolia.blockscout.com/address/0x5a7c7c075a0cc782c5f6167f2344e83b00937851)     | [Creation](https://base-sepolia.blockscout.com/tx/0x319f930faf3d392a500934dc82beaf1978ec66e9bdc0adfabfc7f49cfc88a4f2)     | [`0x8B343a19Ba9c3E53c8eCd968F525e8edB5f24e31`](https://base-sepolia.blockscout.com/address/0x8B343a19Ba9c3E53c8eCd968F525e8edB5f24e31)     |

The hosted builder supports both Testnet and Mainnet. The testnet walkthrough uses Lasna, and the recorded real-USDC proof uses Reactive Mainnet. All 32 deployed contracts across all six networks—factories, validators, implementations, delegatecall sub-modules (`WorkflowAgentReactV2`, `WorkflowAgentFeedbackV2`, `WorkflowVaultSettlementV2`), and proof `ERC1967Proxy` contracts—are source-verified on Sourcify (which feeds Reactscan), and Unichain Mainnet, Unichain Sepolia, and Base Sepolia are also verified on Blockscout with resolved proxy implementations and decoded events. Run `npm run check:verified` to recheck live explorer verification status, or see the [contract verification helper](scripts/verify-contracts-v2.mjs). [Mainnet source revision](https://github.com/zaikaman/Rulebook/tree/8374e68e876c0a06ffdfa9802620feb29c26cd28/contracts/src/workflow/v2) · [Testnet source revision](https://github.com/zaikaman/Rulebook/tree/7eb7cc9506f6e07557a4377501936d79b5bb2dc3/contracts/src/workflow/v2) · [Testnet deployment record](deployments/workflows-v2.json) · [Mainnet deployment record](deployments/workflows-v2-mainnet.json) · [Mainnet release smoke](deployments/workflows-v2-mainnet-smoke.json)

## Run locally

Use Node.js 24 and Foundry 1.9.0 from the repository root:

```sh
git submodule update --init --recursive
npm ci
npx playwright install chromium
```

### Frontend with public RPCs

Copy `frontend/.env.example` to `frontend/.env` and set the factory configuration for the network you want to use. Set `VITE_WORKFLOW_V2_ACTIVATION=true` to enable wallet-signed activation. Build the shared package, then start the frontend on its own. [Frontend environment](frontend/.env.example) · [Deployment configuration](docs/workflows.md#deploy-and-verify)

```sh
npm run build -w packages/shared
npm run dev -w frontend
```

### Full stack

Copy the backend and frontend `.env.example` files to `.env` in their respective directories. Configure Supabase service access in the backend and set `DATABASE_URL` or `SUPABASE_DB_URL` to apply migrations to your development database. Use matching deployment settings for the client and API. [Backend environment](backend/.env.example) · [Frontend environment](frontend/.env.example) · [Deployment configuration](docs/workflows.md#deploy-and-verify)

```sh
npm run migrate -w backend
npm run build -w packages/shared
npm run dev
```

## Verification

The standard suites list **664 test cases** as of December 1, 2026. The snapshot counts each Foundry fuzz or invariant test once. The separate Mainnet fork suite is excluded.

| Suite      | Cases | What it checks                                                                                                                                                            | Run from the repository root |
| ---------- | ----: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Foundry    |   201 | Trigger dispatch, Vault authorization, replay protection, settlement, and weekly budgets. [Contract tests](contracts/test/)                                               | `npm test -w contracts`      |
| Vitest     |   379 | 63 shared cases for recipes, simulation, and program encoding, 165 backend cases for indexing and proof reads, and 151 frontend cases for builder and workspace behavior. | `npm test`                   |
| Playwright |    84 | Runs Chromium on a local Anvil setup for onboarding, building and simulating a workflow, and inspecting execution proof. [Browser tests](frontend/e2e/)                   | `npx playwright test`        |

Run `npm run verify` for the full repository gate, including Solidity coverage. To focus on what judges see in the walkthrough, run the simulator and verification browser specs.

```sh
npx playwright test workflow-simulator-v2.spec.ts workflow-verification-v2.spec.ts
```

Local integration tests exercise contract behavior with controlled event delivery. The explorer receipts document live execution on the listed networks. [CI workflow](.github/workflows/ci.yml) · [Coverage gates and automated evidence](docs/submission-evidence.md#verified-automated-evidence) · [Deployment guide](deployments/README.md)

### Verify operation without the backend

With the tools and dependencies from [Run locally](#run-locally), run the outage tests from the repository root. The browser test blocks Rulebook’s API calls while the local Anvil RPCs stay available. It checks workflow discovery and editing, a signed pause and USDC withdrawal, copying an on-chain listing, and opening a bundled proof. [Outage browser test](frontend/e2e/offline-backend.spec.ts)

```sh
npm run build -w packages/shared
npm run build -w contracts
npx playwright test frontend/e2e/offline-backend.spec.ts
```

### Verify the Mainnet and Testnet receipts

After installing dependencies with `npm ci`, run this from the repository root.

```sh
npm run verify:evidence
```

The verifier matches Agent dispatches and Vault outcomes to the recorded runs on Mainnet and Testnet. It checks the exact USDC transfer that triggered each sweep and the USDC payout to the configured recipient. For scheduled buys, it matches the input USDC and output WETH transfers to the Vault’s recorded step. The command needs no wallet or API key and sends no transactions. [Mainnet record](deployments/workflows-v2-mainnet-smoke.json) · [Testnet record](deployments/workflows-v2-smoke.json) · [Verifier source](scripts/verify-evidence.mjs)

### Verify the mainnet payout through public RPC

From the repository root, run `npm ci` and `npm run build -w packages/shared`. Save the example as `verify-sweep.mjs` at the root and run `node verify-sweep.mjs`.

It checks that the Agent dispatched from the exact origin log, that the authorized callback proxy delivered the matching Vault outcome, and that the callback itself paid the configured recipient. It reads public RPCs and needs no wallet or application credentials.

<details>
<summary>Read-only receipt verifier (JavaScript)</summary>

```js
import assert from 'node:assert/strict';
import { getChain, workflowAgentV2Abi, workflowVaultV2Abi } from '@rulebook/shared';
import { createPublicClient, erc20Abi, http, parseEventLogs, parseUnits } from 'viem';

const unichain = createPublicClient({
  transport: http('https://mainnet.unichain.org'),
});

const reactive = createPublicClient({
  transport: http('https://mainnet-rpc.rnk.dev/'),
});

const hashes = {
  origin: '0x3ef8d3f6b9f857b349e655b2e615a286658b33ec8820ea6a49f2b10ad49ec838',
  dispatch: '0xbedbe8c898b1bf4a824eb39b32e3f390ebbcb0f1b237b025e08464b13dc156c5',
  settlement: '0x63737868a22d14643c94953666ad2bf90f3d4b25594f231f9814c57c52a02bc7',
};

const expected = {
  agent: '0x68f69958dadd623d451aa7f0e3039a212da3f275',
  vault: '0xbb09d647ebc2bc104e6e550122c489c4531a7bf0',
  recipient: '0x46cc04de981e603958e4612f877d72427c5b6544',
  runId: '0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca',
};
const { callbackProxy, usdc } = getChain(130);
const sameAddress = (a, b) => a?.toLowerCase() === b?.toLowerCase();

const [originChain, reactiveChain, origin, dispatch, settlement] = await Promise.all([
  unichain.getChainId(),
  reactive.getChainId(),
  unichain.getTransactionReceipt({ hash: hashes.origin }),
  reactive.getTransactionReceipt({ hash: hashes.dispatch }),
  unichain.getTransactionReceipt({ hash: hashes.settlement }),
]);

assert.equal(originChain, 130);
assert.equal(reactiveChain, 1597);
for (const receipt of [origin, dispatch, settlement]) {
  assert.equal(receipt.status, 'success');
}

const decisions = parseEventLogs({
  abi: workflowAgentV2Abi,
  eventName: 'Dispatched',
  logs: dispatch.logs,
});
const decision = decisions.find(
  ({ address, args }) =>
    sameAddress(address, expected.agent) &&
    args.originTransaction === hashes.origin &&
    args.runId === expected.runId,
);
assert.ok(decision, 'Match the Agent dispatch to the origin transaction and run');
assert.equal(decision.args.originChain, originChain);
assert.equal(decision.args.chain, originChain);

const originTransfers = parseEventLogs({
  abi: erc20Abi,
  eventName: 'Transfer',
  logs: origin.logs,
});
const payment = originTransfers.find(
  ({ address, args, logIndex }) =>
    sameAddress(address, usdc) &&
    BigInt(logIndex) === decision.args.originLogIndex &&
    sameAddress(args.to, expected.vault),
);
assert.ok(payment, 'Match the USDC transfer to the dispatched log index');
assert.equal(payment.args.value, parseUnits('1.20', 6));

const outcomes = parseEventLogs({
  abi: workflowVaultV2Abi,
  eventName: 'Outcome',
  logs: settlement.logs,
});
const outcome = outcomes.find(
  ({ address, args }) =>
    sameAddress(address, expected.vault) &&
    args.runId === expected.runId &&
    args.workflow === decision.args.workflow,
);
assert.ok(outcome, 'Match the Vault outcome to the dispatched workflow and run');
assert.ok(sameAddress(settlement.to, callbackProxy), 'Verify the callback proxy');
assert.equal(outcome.args.status, 1, 'The Vault marked the run confirmed');

const settlementTransfers = parseEventLogs({
  abi: erc20Abi,
  eventName: 'Transfer',
  logs: settlement.logs,
});
const payout = settlementTransfers.find(
  ({ address, args }) =>
    sameAddress(address, usdc) &&
    sameAddress(args.from, expected.vault) &&
    sameAddress(args.to, expected.recipient),
);
assert.ok(payout, 'Verify a USDC payout from the Vault to the recipient');
assert.equal(payout.args.value, parseUnits('0.20', 6));

console.log('Confirmed 1.20 USDC in and 0.20 USDC out for', expected.runId);
```

</details>

## Project structure

| Area                                                                                                                                                       | Contents                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [Contracts](contracts/src/workflow/v2/) · [tests](contracts/test/)                                                                                         | Reactive Agents, Vaults, factories, workflow validation, and settlement.      |
| [Shared package](packages/shared/) · [frontend](frontend/src/workflows/)                                                                                   | Recipes, program encoding, visual builder, approval review, and proof viewer. |
| [Indexer](backend/src/workflows/indexerV2.ts) · [Workflow API](backend/src/workflows/routesV2.ts) · [Proof page](frontend/src/workflows/WorkflowProof.tsx) | Cross-chain indexing for Activity and proofs with direct RPC fallback.        |
| [Deployment records](deployments/)                                                                                                                         | Network configuration, deployed revisions, and release smoke records.         |

## Further reading

- Recipes, account setup, funding, and operational behavior. [Workflow guide](docs/workflows.md)
- Full receipt trails, deployed source revisions, and submission checklist. [Submission evidence](docs/submission-evidence.md)
- Buildathon development history. [Repository commits](https://github.com/zaikaman/Rulebook/commits/main/)

## License

[MIT](LICENSE)
