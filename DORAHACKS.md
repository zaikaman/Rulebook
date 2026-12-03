# Rulebook

**Save from irregular income every time you get paid.**

Rulebook is a visual builder for wallet-authorized on-chain automations. Choose what the rule watches, what it pays, and how much it can spend. Preview the result before signing. Once the rule is active, Reactive Omni watches for matching events and requests settlement from your Vault, even after you close the app.

**Reactive Omni Buildathon · Set It and Forget It · November 5–December 5, 2026**

[Open Rulebook](https://rulebook-chi.vercel.app/) · [Watch the 2:48 captioned demo](https://www.youtube.com/watch?v=nt2Qpk1_H1Q) · [Inspect a live Mainnet run](https://rulebook-chi.vercel.app/runs/0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca?network=mainnet) · [Source repository](https://github.com/zaikaman/Rulebook)

## Try it without a wallet

1. Open the [Mainnet income sweep proof](https://rulebook-chi.vercel.app/runs/0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca?network=mainnet). A separate wallet sent **1.20 USDC** to a Unichain Vault, and the Vault paid **0.20 USDC** to the configured recipient. Open the origin, Reactive dispatch, and settlement receipts from the proof.
2. Choose **Try the income sweep** to open the Testnet recipe. Select **Unichain Sepolia**. Set a **1 USDC** minimum and a **0.20 USDC** payout, plus a **0.25 USDC** smaller threshold and a **0.05 USDC** smaller payout. Enter a recipient address you control and choose **Open in builder**. [Open the Testnet recipe](https://rulebook-chi.vercel.app/workflows/new?recipe=income-sweep&network=testnet)
3. Open **Test** in the builder inspector. Try **1.20 USDC** for the larger payout, **0.60 USDC** for the smaller payout, and **0.10 USDC** for no dispatch. The canvas highlights the evaluated path. The preview runs locally and sends no transaction. [Compare the live smaller branch on Testnet](https://rulebook-chi.vercel.app/runs/0xfa496fb75cc35521f8bdc9baf81a48ec3553d8a2c60202d889fea014d603f0de?network=testnet)
4. Set a **1 USDC** weekly budget in **Workflow settings**, then open **Review workflow**. Check the recipient, settlement network, **0.20 USDC** per-run cap, and weekly budget. [Approval review screenshot](https://github.com/zaikaman/Rulebook/blob/main/docs/demo/stills/approval-review.webp)

To activate the recipe, connect a wallet, fund your Testnet Agent and Vault, authorize the Vault on Unichain Sepolia, then enable watching on Reactive Lasna. The funding guide walks through sending the first payment from a separate wallet, inspecting its proof, and pausing the workflow afterward. [Run your first income sweep](https://github.com/zaikaman/Rulebook/blob/main/docs/workflows.md#run-your-first-income-sweep)

![Rulebook income sweep canvas with two amount-based payout branches](https://raw.githubusercontent.com/zaikaman/Rulebook/main/docs/demo/stills/income-sweep-canvas.webp)

## Live Mainnet evidence

### Income sweep from a separate wallet

On November 28, 2026, a separate payer sent **1.20 USDC** to a Rulebook Vault on Unichain Mainnet. The Reactive Agent dispatched a callback, and the Vault paid **0.20 USDC** to the configured savings address. The `Dispatched` event identifies the source transaction and log index. The Vault’s confirmed `Outcome` carries the same run ID, and the settlement receipt records the actual token transfer. [Origin payment](https://uniscan.xyz/tx/0x3ef8d3f6b9f857b349e655b2e615a286658b33ec8820ea6a49f2b10ad49ec838) · [Reactive dispatch](https://reactscan.net/tx/0xbedbe8c898b1bf4a824eb39b32e3f390ebbcb0f1b237b025e08464b13dc156c5) · [Vault settlement](https://uniscan.xyz/tx/0x63737868a22d14643c94953666ad2bf90f3d4b25594f231f9814c57c52a02bc7)

### One scheduled buy authorization, three UTC dates

A daily scheduled buy was enabled once in the hosted builder. The same workflow and authorization epoch settled three **0.10 USDC** swaps on Unichain Mainnet. Reactive Mainnet supplied the on-chain `Cron100` ticks. The workflow spent **0.30 USDC** in total. [Workflow ID, authorization epoch, and receipt verification](https://github.com/zaikaman/Rulebook/blob/main/docs/submission-evidence.md#scheduled-buys-from-one-mainnet-authorization)

| Settlement (UTC)    | USDC spent | WETH received        | Reactive trigger                                                                                       | Reactive dispatch                                                                                       | Unichain callback                                                                                       | Public proof                                                                                                                    |
| ------------------- | ---------- | -------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-01 06:07:43 | 0.10       | 0.000058687653944566 | [Cron100](https://reactscan.net/tx/0x8801e1c3fb52369a3cb9bb744cabb87abd0ff56b2d252b12f88f8464d8c5c1ef) | [Dispatch](https://reactscan.net/tx/0x412401faf1da665512fd02391aed373c4d328afcff0f50aa6447278e27ca5980) | [Settlement](https://uniscan.xyz/tx/0xf211afba28d58fb7143e8e4cd23a616c9b46efb62d6f0630496371d0dd2d5974) | [Open](https://rulebook-chi.vercel.app/runs/0x7d164989164542ae58d3419ae5385906595dccf41cfb5c52d9a9073f3aa59348?network=mainnet) |
| 2026-12-02 06:07:51 | 0.10       | 0.000059697031437938 | [Cron100](https://reactscan.net/tx/0x0fc8f01daa0d0d0f2eec55eb7ffd3e4d4eefaf4bac0dd539bfd299012ae223f2) | [Dispatch](https://reactscan.net/tx/0x0a40db341278ab43b2f2f7ac0ace2ca7bc472ccf7adaa917c0de5f7ab2fceecb) | [Settlement](https://uniscan.xyz/tx/0xb7992911fa044403f42adf8849e3ca59d2457bbe2edde58e3e7d7f40d2c39efb) | [Open](https://rulebook-chi.vercel.app/runs/0x5684c78a70142e45ca3c66ef7d30a54dccc641a7ce25e39977187357ab95d0fc?network=mainnet) |
| 2026-12-03 06:07:19 | 0.10       | 0.000062993050327277 | [Cron100](https://reactscan.net/tx/0x0abd8a17f7ec5eeef57436428fc74b4baef5ca77f898586a5df65df6cca4bc72) | [Dispatch](https://reactscan.net/tx/0x63967039895d3259d8f1a78703bab969b5563446d94a545b01c75cbc06b5f254) | [Settlement](https://uniscan.xyz/tx/0x63083acb2990837eac29ff2914d57355d464c8ae6ea1cb265d294c4e24d1a129) | [Open](https://rulebook-chi.vercel.app/runs/0x21d895e1594fb9e968a1ea4cd35119deeb3099a5f784d152d82adadf0aa3c9da?network=mainnet) |

### Six scripted payment sweeps, including a weekly-cap skip

A separate payer wallet sent six scripted payments. Each on-chain payment triggered its own Reactive dispatch. Five callbacks paid the configured recipient. The sixth recorded `WeeklyBudgetExceeded` and paid zero. The Vault still received the incoming payment. The December 2 batch used a hosted cron request to start the test runner. [Full batch evidence](https://github.com/zaikaman/Rulebook/blob/main/docs/submission-evidence.md#scripted-mainnet-income-sweeps)

| Payment (UTC)       | What it proves           | Amount (USDC)        | Outcome     | Unichain origin                                                                                      | Reactive dispatch                                                                                       | Unichain callback                                                                                     |
| ------------------- | ------------------------ | -------------------- | ----------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 2026-11-29 09:09:12 | Payment-triggered payout | 0.10 in / 0.025 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0xb27d55bc14e47591766d26961dd16afc71f61af8a456d48a844a9633d2b7c78e) | [Dispatch](https://reactscan.net/tx/0xa484aa965f571154cec726bcb466c41c998adf4985619d62a725689124f755e8) | [Callback](https://uniscan.xyz/tx/0x950ba844b9a4accb75b8761a262d3b6ca844630e888796e03390ccbe73103211) |
| 2026-11-29 09:10:20 | Payment-triggered payout | 0.12 in / 0.030 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0x95e5c42ab24047a7cf8cb4c4d39f29f74f3b8119edd7419743f009137619a74d) | [Dispatch](https://reactscan.net/tx/0xbc4a110bed7cd2fdf32294a9740ed39fb607adf7420448990372abac84962022) | [Callback](https://uniscan.xyz/tx/0x14e67253b336ac638fc1d7140302ea4c8eeeb9a479f80640937100a21d3ae015) |
| 2026-12-01 05:03:00 | Payment-triggered payout | 0.14 in / 0.035 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0x157c78c238d1ca8c995d3bbae70c0c0eeffd5694d1dec6f9a31207ff079cbd03) | [Dispatch](https://reactscan.net/tx/0x2555fd61107b182ea5dce149c555046218e6d0cec0a3826d76571f2244b8bc24) | [Callback](https://uniscan.xyz/tx/0xd600a7db0924c1fc07de0b6d562ae7c1a10800332e91e9c62a0d565d5529cfe5) |
| 2026-12-01 05:03:43 | Payment-triggered payout | 0.16 in / 0.040 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0x0cc21bbbda14bc53435ef984f470973e76264f58cd8ecdaa8b3d20526ab97dcb) | [Dispatch](https://reactscan.net/tx/0xc7825905e6827a205b5c2df8e0bae6b333a4223cd642297715d8ef1176577dd8) | [Callback](https://uniscan.xyz/tx/0xb118f1bbbea769333107eb40be5a351beea3ccadb4d99e7f3a8e3c1897f907c7) |
| 2026-12-02 05:05:56 | Payment-triggered payout | 0.18 in / 0.045 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0xd8bc27835aee1875eb7abe533759a5b80d8b9b7eae945121a8a716812c384278) | [Dispatch](https://reactscan.net/tx/0xf9f033d4ce534d16663f090a9900fbed2740a16c7d0edcc0e29127b047474bbb) | [Callback](https://uniscan.xyz/tx/0x5ea76d91bf602622d6c2414a65558ad8333fc1a118d10acb684763fb6c5602a6) |
| 2026-12-02 05:06:41 | Weekly cap enforced      | 0.11 in / 0 paid     | `SKIPPED`   | [Payment](https://uniscan.xyz/tx/0x9e9b658c407cde5f73bdd269b786f5cd5a136f929760672d391b22682dbb2a33) | [Dispatch](https://reactscan.net/tx/0x943cfddf6489f4e3e1cbb9cda1e9fc0fc597dbe722dd8181465d6d67de347339) | [Callback](https://uniscan.xyz/tx/0x611ce6a6a9310ed54cc048b86eb965087404c21c3371dfe473f370752c822efd) |

The batch used **0.81 USDC** in trigger payments and paid out **0.175 USDC**. Its journal recorded approximately **$0.881 gross through December 2 at 05:07 UTC**, including trigger payments, scripted wallet gas, and shared execution fees. The scheduled-buy capital is tracked separately. [Cost and receipt details](https://github.com/zaikaman/Rulebook/blob/main/docs/submission-evidence.md#scripted-mainnet-income-sweeps)

The archive contains **23 recorded runs**. It covers 16 Mainnet runs, six Testnet smoke runs, and one queued Testnet recovery. The release runs exercised both sweep branches and a scheduled buy on each of Unichain and Base Mainnet. [Complete receipt index](https://github.com/zaikaman/Rulebook/blob/main/docs/submission-evidence.md) · [Mainnet release receipts](https://github.com/zaikaman/Rulebook/blob/main/docs/submission-evidence.md#mainnet-release-receipt-trails)

## How Reactive Omni runs a workflow

**Origin payment or cron tick → Reactive Agent → destination callback proxy → wallet-owned Vault.**

1. **Build and authorize.** The builder encodes the trigger, checks, ordered actions, and per-run caps. The owner reviews the recipient, settlement network, limits, and expiry, then authorizes the exact program on the Vault and enables it on the Agent. [Shared recipe code](https://github.com/zaikaman/Rulebook/blob/main/packages/shared/src/workflowV2Recipes.ts) · [Program validation](https://github.com/zaikaman/Rulebook/blob/main/contracts/src/workflow/v2/WorkflowProgramV2.sol)
2. **Watch and dispatch.** The Agent subscribes to matching events and requests callbacks with the origin chain, transaction hash, log index, and observed value. Scheduled rules wake on `Cron100` and check timestamp eligibility. An eligible origin can settle at most once. [Agent](https://github.com/zaikaman/Rulebook/blob/main/contracts/src/workflow/v2/WorkflowAgentV2.sol) · [Reactive dispatch logic](https://github.com/zaikaman/Rulebook/blob/main/contracts/src/workflow/v2/WorkflowAgentReactV2.sol)
3. **Check the rule and settle.** The Vault authenticates the callback proxy and linked Agent, checks the authorized program and epoch, evaluates the branch, and enforces per-run and weekly spending limits before recording an outcome. [Vault](https://github.com/zaikaman/Rulebook/blob/main/contracts/src/workflow/v2/WorkflowVaultV2.sol) · [Settlement logic](https://github.com/zaikaman/Rulebook/blob/main/contracts/src/workflow/v2/WorkflowVaultSettlementV2.sol)
4. **Show the proof.** Rulebook indexes dispatch and outcome events for Activity. The public proof connects the same run from origin to settlement and shows actual spend and recipients when receipt data is available. [Indexer](https://github.com/zaikaman/Rulebook/blob/main/backend/src/workflows/indexerV2.ts) · [Proof viewer](https://github.com/zaikaman/Rulebook/blob/main/frontend/src/workflows/WorkflowProof.tsx)

The owner can revoke Vault authorization before disabling Agent watching. Revocation blocks payouts from callbacks still in flight when it takes effect. The owner can withdraw unused principal. Agent and Vault upgrades require the owner to opt in to a factory-approved implementation. [Workflow guide](https://github.com/zaikaman/Rulebook/blob/main/docs/workflows.md) · [Upgrade design](https://github.com/zaikaman/Rulebook/blob/main/docs/decisions/0003-opt-in-uups-upgrades.md)

### Recovery and operation during an API outage

- **Live queue recovery.** A **0.01 test USDC** transfer on Base Sepolia queued on Reactive Lasna, dispatched seven Lasna blocks later, and settled on Unichain Sepolia under the same run ID. [Open the recovery proof](https://rulebook-chi.vercel.app/runs/0x42295b622bd5a7dac7c51de388db134152f370472ec126293a6c41d3280033be?network=testnet) · [All four receipts](https://github.com/zaikaman/Rulebook/blob/main/docs/submission-evidence.md#queued-testnet-event-that-later-settled)
- **Budget race and replay protection.** A Foundry integration test dispatches two payments against a **1 USDC** weekly budget before either callback settles. The first pays **1 USDC** and the second skips. After the owner raises the budget to **2 USDC**, the queued payment settles once. Redelivering the original and retry callbacks leaves the recipient at **2 USDC** across both payments. [Recovery test](https://github.com/zaikaman/Rulebook/blob/main/contracts/test/integration/WorkflowV2.t.sol) · [Weekly budget guide](https://github.com/zaikaman/Rulebook/blob/main/docs/runbooks/weekly-budgets.md)
- **Backend outage.** Active automations continue on-chain. With working public RPCs, the browser can read and edit workflows, pause them, update limits, top up credits, and withdraw principal. It can also copy an on-chain Marketplace listing and open a bundled or RPC-backed proof. Indexed Activity, cloud archives, Marketplace metrics, the assistants, and Telegram depend on backend services. **Network endpoints** lets users replace an RPC or connect a compatible indexer. [Outage browser test](https://github.com/zaikaman/Rulebook/blob/main/frontend/e2e/offline-backend.spec.ts) · [Network settings guide](https://github.com/zaikaman/Rulebook/blob/main/docs/workflows.md#network-endpoints-and-backend-outages)

## What users can build

Start from scratch or choose from **13 recipes**. Each check creates **Yes** and **Otherwise** paths, with up to three checks and three ordered actions per path and 15 nodes per program. [Workflow guide](https://github.com/zaikaman/Rulebook/blob/main/docs/workflows.md)

| Category                     | Recipes                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| Payments                     | Income sweep, recurring transfer, balance refill                                            |
| Trading                      | Scheduled buy, buy more on a dip, limit buy, take profit, trailing stop, price-band trading |
| Monitoring and wallet safety | Large-transfer alert, price alert, price-range alert, inactivity payout                     |

- **Rulewright** turns a plain-language request into an editable draft. The builder also offers a local simulator and a review of the exact limits and recipients before wallet approval. [Rulewright service](https://github.com/zaikaman/Rulebook/blob/main/backend/src/rulewright/service.ts)
- **Bookkeeper** answers read-only questions about workflow status, Vault funds, watching credit, and recent runs using a wallet-scoped session. [Bookkeeper guide](https://github.com/zaikaman/Rulebook/blob/main/docs/assistant.md)
- **Marketplace** copies a public rule into an editable draft with its trigger, branches, and per-run caps. The copier supplies payout recipients and weekly budgets. [Browse Testnet Marketplace](https://rulebook-chi.vercel.app/marketplace?network=testnet)
- **Account & Vault** shows USDC and WETH principal, Reactive watching credit, and settlement callback credit. The owner can top up or withdraw principal. Workflow health identifies low credit, budget exhaustion, and pending callbacks and links to the relevant control. [Workflow costs](https://rulebook-chi.vercel.app/cost?network=testnet) · [Failure and recovery guide](https://github.com/zaikaman/Rulebook/blob/main/docs/runbooks/workflow-failures.md)
- **Activity and Telegram** show results and queue history. Telegram can send private low-credit notices, run updates, and inactivity warnings. An inactivity rule uses a 24-hour grace period and a final ten-minute confirmation window. The Vault’s **Check in** action clears a pending payout. [Telegram guide](https://github.com/zaikaman/Rulebook/blob/main/docs/runbooks/telegram-notifications.md)

## Deployed contracts

Mainnet uses Reactive Mainnet with Unichain and Base. Testnet uses Reactive Lasna with Unichain Sepolia and Base Sepolia. Supported triggers can watch an origin chain separately from the settlement chain. Sourcify confirms **32 deployed contracts across six networks**. [Mainnet deployment record](https://github.com/zaikaman/Rulebook/blob/main/deployments/workflows-v2-mainnet.json) · [Testnet deployment record](https://github.com/zaikaman/Rulebook/blob/main/deployments/workflows-v2.json)

| Network                    | Contract role | Factory address                                                                                                                            | Factory transaction                                                                                                       | Proof contract                                                                                                                             |
| -------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Reactive Mainnet (`1597`)  | Agent factory | [`0x835e1185187d75d71ff235f1b9f1cf44e82b713f`](https://reactscan.net/address/0x835e1185187d75d71ff235f1b9f1cf44e82b713f)                   | [Creation](https://reactscan.net/tx/0xe1154ebc2b262b5af25940d07994db228ab8c6c109ed9cff8dfe26b5524d7264)                   | [`0x68F69958dadd623D451aa7F0E3039a212Da3f275`](https://reactscan.net/address/0x68F69958dadd623D451aa7F0E3039a212Da3f275)                   |
| Unichain Mainnet (`130`)   | Vault factory | [`0x574bd216f4b19fec19df0d37d5dc399518452000`](https://uniscan.xyz/address/0x574bd216f4b19fec19df0d37d5dc399518452000)                     | [Creation](https://uniscan.xyz/tx/0x926acfa386689821ce9fa0070a3e09ef02cc8a54fbdad3c3d94b0fe0645d705a)                     | [`0xbb09d647Ebc2BC104E6E550122C489C4531a7bF0`](https://uniscan.xyz/address/0xbb09d647Ebc2BC104E6E550122C489C4531a7bF0)                     |
| Base Mainnet (`8453`)      | Vault factory | [`0x4ffaff13393e73e775c2d3160bc8036ba45123d5`](https://basescan.org/address/0x4ffaff13393e73e775c2d3160bc8036ba45123d5)                    | [Creation](https://basescan.org/tx/0x2efc2de62b9a0008b40b76a4726e36e5cb7d23310685e3c4e7ba8b5a6395d8a0)                    | [`0x4DdF336d9c12E390A541F43F2e222953fbb749fe`](https://basescan.org/address/0x4DdF336d9c12E390A541F43F2e222953fbb749fe)                    |
| Reactive Lasna (`5318007`) | Agent factory | [`0xe8779e7c2eef222d8df44191ef1a7993df5778bf`](https://lasna.reactscan.net/address/0xe8779e7c2eef222d8df44191ef1a7993df5778bf)             | [Creation](https://lasna.reactscan.net/tx/0x0fd13fd16bb54f2b1396f4f269cf7315180146c47acce4905b1bfd539d439c22)             | [`0x026B69EBF52aE7F0568B544A41B805bdcfa9746a`](https://lasna.reactscan.net/address/0x026B69EBF52aE7F0568B544A41B805bdcfa9746a)             |
| Unichain Sepolia (`1301`)  | Vault factory | [`0x273f4b5ed558326ac3355a84f5f60e291c7db6d6`](https://unichain-sepolia.blockscout.com/address/0x273f4b5ed558326ac3355a84f5f60e291c7db6d6) | [Creation](https://unichain-sepolia.blockscout.com/tx/0x66fad58a7add12ed3f20e5c04798df752da0e6453177ea24e9ac2df0071926e8) | [`0xb814D7C2246903AAf83767e07EC0660508483c52`](https://unichain-sepolia.blockscout.com/address/0xb814D7C2246903AAf83767e07EC0660508483c52) |
| Base Sepolia (`84532`)     | Vault factory | [`0x5a7c7c075a0cc782c5f6167f2344e83b00937851`](https://base-sepolia.blockscout.com/address/0x5a7c7c075a0cc782c5f6167f2344e83b00937851)     | [Creation](https://base-sepolia.blockscout.com/tx/0x319f930faf3d392a500934dc82beaf1978ec66e9bdc0adfabfc7f49cfc88a4f2)     | [`0x8B343a19Ba9c3E53c8eCd968F525e8edB5f24e31`](https://base-sepolia.blockscout.com/address/0x8B343a19Ba9c3E53c8eCd968F525e8edB5f24e31)     |

## Verify independently

Public run proofs are wallet-free. The receipt verifier uses public RPCs and the source check uses Sourcify. Both commands run without an API key. From a local clone with Node.js 24 and Foundry 1.9.0 installed, run the following from the repository root.

```sh
git submodule update --init --recursive
npm ci
npm run verify:evidence
npm run check:verified
```

The receipt verifier checks **95 receipt checks** across the 23 documented runs, including schedule ticks, swap amounts, payout recipients, the weekly-cap skip, and the queued recovery. Follow an origin log to `Dispatched`, match the run ID to the Vault’s `Outcome`, and inspect the settlement token transfers. [Receipt verifier source](https://github.com/zaikaman/Rulebook/blob/main/scripts/verify-evidence.mjs) · [Trace a receipt through the code](https://github.com/zaikaman/Rulebook/blob/main/docs/submission-evidence.md#trace-a-receipt-through-the-code)

The standard suites passed **690 test cases** in local verification. The total uses Foundry’s reported results, which count the six invariant checks as one campaign, and excludes the opt-in Mainnet fork suite. The December 3, 2026 CI run measured **96.8% line coverage** and **85.1% branch coverage** for Solidity. [CI run](https://github.com/zaikaman/Rulebook/actions/runs/47049607890)

| Suite      | Cases | Coverage                                                                                 |
| ---------- | ----: | ---------------------------------------------------------------------------------------- |
| Foundry    |   196 | Authorization, dispatch, settlement, weekly budgets, and replay protection               |
| Vitest     |   402 | 65 shared, 171 backend, and 166 frontend cases                                           |
| Playwright |    92 | Chromium onboarding, building, simulation, accessibility, proof, and API outage behavior |

Install Chromium with `npx playwright install chromium` and run `npm run verify` for the full suite. The repository README also covers frontend-only and full-stack development. [Local setup](https://github.com/zaikaman/Rulebook#run-locally) · [Verification guide](https://github.com/zaikaman/Rulebook#verification)

## Set It and Forget It

The income sweep turns an irregular payment into a savings transfer within the owner’s limits. The scheduled buy shows the same model for time-based automation. The builder makes the rule reviewable before signing, Reactive makes it run after setup, and public receipts show what happened afterward. [Buildathon track brief](https://blog.reactive.network/reactive-omni-buildathon-thirty-days-to-find-out-what-one-second-buys/#set-it-and-forget-it) · [MIT license](https://github.com/zaikaman/Rulebook/blob/main/LICENSE)
