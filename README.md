<div align="center">

# Rulebook

**An eligible payment to your Rulebook Vault can fund your savings while the app is closed.**

Build a rule on a visual canvas, approve it with your wallet, and leave it running. Reactive Omni watches for the event. Your Vault carries out the approved action within the limits you set.

**On mainnet, a 1.20 USDC payment triggered a 0.20 USDC sweep.** [Open the settlement receipt](https://uniscan.xyz/tx/0x63737868a22d14643c94953666ad2bf90f3d4b25594f231f9814c57c52a02bc7)

[Live testnet builder](https://rulebook-chi.vercel.app/workflows/new?network=testnet) · [90-second captioned demo](docs/demo/rulebook-buildathon.mp4) · [Wallet-free proof](https://rulebook-chi.vercel.app/runs/0xfde2a4ef2a2dbebae6417c14112ef7ab6626867c7da52fd50d784e71aac57309?network=testnet) · [Mainnet receipts](#mainnet-proof) · [Contract addresses](#deployed-contracts)

Reactive Omni Buildathon · **Set It and Forget It** · [Official track brief](https://blog.reactive.network/reactive-omni-buildathon-thirty-days-to-find-out-what-one-second-buys/#set-it-and-forget-it)

[![CI](https://github.com/zaikaman/Rulebook/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/zaikaman/Rulebook/actions/workflows/ci.yml)

</div>

Frames from the testnet demo, including a recorded callback on Unichain Sepolia. [Watch the walkthrough](docs/demo/rulebook-buildathon.mp4) · [Read the transcript](docs/demo/README.md)

<p align="center"><img src="docs/demo/stills/income-sweep-canvas.webp" alt="Rulebook income sweep canvas. A Vault deposit can send 0.20 USDC, send 0.05 USDC, or skip depending on its amount." width="100%"></p>

| Start from a recipe                                                                                                                                | See what your wallet will sign                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/demo/stills/recipe-inputs.webp" alt="Income sweep recipe with the USDC thresholds and payout amounts">                              | <img src="docs/demo/stills/approval-review.webp" alt="Wallet approval review showing the recipient, per-run caps, and weekly budget">       |
| **Follow all three transactions**                                                                                                                  | **Inspect the resulting transfer**                                                                                                          |
| <img src="docs/demo/stills/public-run-proof.webp" alt="Public proof page with the origin, Reactive Lasna dispatch, and Vault settlement receipts"> | <img src="docs/demo/stills/callback-transfer.webp" alt="Unichain Sepolia explorer showing a 0.20 test USDC transfer in the Vault callback"> |

## The problem

When you get paid at irregular times, setting aside money for taxes or savings means remembering to act after every transfer. Rulebook lets you use the size of the payment to decide how much to send, choose where it goes, and set a ceiling on what the Vault can spend.

## What Rulebook does

1. **Define the rule.** Pick the Income sweep recipe or build on the canvas. In the demo, payments of at least **1.00 USDC** sweep **0.20 USDC**. Payments from **0.25** to below **1.00** sweep **0.05 USDC**. Smaller payments move nothing.
2. **Sign the limits.** Review the recipient, per-run caps, and optional weekly budget. Your wallet authorizes the program on the Vault, then enables it on the Agent.
3. **Run when the payment arrives.** Reactive delivers the matching event to the Agent. The Agent requests the callback, and the Vault checks the signed rule before it sends funds.
4. **Check the outcome.** Open **Activity → Public proof** to see the decision and all three transactions. The owner can pause the rule or withdraw Vault principal. [Workflow controls and funding](docs/workflows.md)

## Outcomes to inspect

| Outcome                                        | Open this                                                                                                                                                      | What the evidence shows                                                                                                             |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **A payment funds savings on mainnet**         | [Follow the three receipts](#mainnet-proof)                                                                                                                    | A separate wallet sent 1.20 real USDC. The Reactive dispatch and Unichain callback share a run ID, and the callback paid 0.20 USDC. |
| **A smaller payment takes a different branch** | [Open the 0.60 USDC testnet run](https://rulebook-chi.vercel.app/runs/0xfa496fb75cc35521f8bdc9baf81a48ec3553d8a2c60202d889fea014d603f0de?network=testnet)      | The recipe sent 0.05 test USDC. The proof page opens without a wallet.                                                              |
| **A schedule buys WETH**                       | [Open the Base Sepolia scheduled run](https://rulebook-chi.vercel.app/runs/0xc2bd27dd53053da6eb65c0379216aa06dc5c9e5332db294a73fc715a10c11477?network=testnet) | A Lasna cron event triggered a Vault swap that spent 0.20 test USDC and received WETH.                                              |

## How Reactive Omni is used

| Component                    | What it does in Rulebook                                                                                                                                            | Where to see it                                                                                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Reactive system contract** | Delivers subscribed logs, including USDC transfers and `Cron100` ticks. Scheduled rules compare timestamps when they wake.                                          | [Reaction and dispatch](contracts/src/workflow/v2/WorkflowAgentReactV2.sol)                                                                                                     |
| **Wallet-owned Agent**       | Holds the enabled program and requests a callback with the origin transaction, log index, and observed amount.                                                      | [Mainnet dispatch](https://reactscan.net/tx/0xbedbe8c898b1bf4a824eb39b32e3f390ebbcb0f1b237b025e08464b13dc156c5) · [Agent source](contracts/src/workflow/v2/WorkflowAgentV2.sol) |
| **Reactive callback proxy**  | Delivers the request on the settlement chain and supplies the sending Agent’s address.                                                                              | [Unichain callback receipt](https://uniscan.xyz/tx/0x63737868a22d14643c94953666ad2bf90f3d4b25594f231f9814c57c52a02bc7)                                                          |
| **Wallet-owned Vault**       | Checks the proxy, linked Agent, program hash, and authorization epoch. It evaluates the signed branch, enforces spending limits, and prevents duplicate settlement. | [Vault source](contracts/src/workflow/v2/WorkflowVaultV2.sol) · [Settlement source](contracts/src/workflow/v2/WorkflowVaultSettlementV2.sol)                                    |

## Evidence

The current deployments have **seven mainnet and six testnet receipt trails**. The featured 1.20 USDC sweep is followed by the release checks on Unichain and Base. Each trail links the origin event, the Reactive dispatch, and the destination callback.

### Mainnet proof

**A 1.20 USDC payment triggered a 0.20 USDC sweep on Unichain Mainnet.** A separate wallet sent the payment. Reactive Mainnet saw the USDC transfer and requested a callback. The Vault executed the signed rule and paid the configured recipient.

| 1. Payment · Unichain                                                                                                 | 2. Dispatch · Reactive                                                                                                 | 3. Settlement · Unichain                                                                                          |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| [1.20 USDC into the Vault](https://uniscan.xyz/tx/0x3ef8d3f6b9f857b349e655b2e615a286658b33ec8820ea6a49f2b10ad49ec838) | [Agent requests callback](https://reactscan.net/tx/0xbedbe8c898b1bf4a824eb39b32e3f390ebbcb0f1b237b025e08464b13dc156c5) | [Vault pays 0.20 USDC](https://uniscan.xyz/tx/0x63737868a22d14643c94953666ad2bf90f3d4b25594f231f9814c57c52a02bc7) |

In the second receipt, the Agent’s `Dispatched` event points back to the payment and its log index. In the third, the Vault’s `Outcome` carries the same run ID and a confirmed status. The USDC `Transfer` in that receipt proves the payout.

Run ID `0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca`. [Contract addresses](#deployed-contracts) · [Run details and deployed source](docs/submission-evidence.md#mainnet-income-sweep)

### Mainnet release receipt trails

The release checks exercised both income-sweep branches and a scheduled USDC-to-WETH buy on each mainnet settlement chain. All amounts are real USDC. [Release smoke record](deployments/workflows-v2-mainnet-smoke.json)

| Settlement chain | Observed outcome             | Origin                                                                                                      | Reactive Mainnet                                                                                        | Settlement                                                                                             |
| ---------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Unichain Mainnet | 0.035 USDC → 0.01 USDC sent  | [USDC transfer](https://uniscan.xyz/tx/0xf90ad71eb2329c208c3631a73f2ef2ecefaea021b6e7da997c7797086e27e404)  | [Dispatch](https://reactscan.net/tx/0xe778aa5adf73fcd8ee8688eed9c9ef341b8c7a4e7283acb91a0f9565525907ce) | [Callback](https://uniscan.xyz/tx/0xc81aba97d54cdfa469c8ce450603119d6f9c8d7a0bd263dea4d3f74c211b4859)  |
| Unichain Mainnet | 0.02 USDC → 0.005 USDC sent  | [USDC transfer](https://uniscan.xyz/tx/0x17f8bbc55545254cfdb41108ea5f1ff744a30193a54ef07a6256d1e4f497281a)  | [Dispatch](https://reactscan.net/tx/0xb68c696e6838b821810dff0c7156da8ea2c283aad5b56e6f18ac28c894c1be0f) | [Callback](https://uniscan.xyz/tx/0x0e09ab05e9e4180b29d15790da305b60f5fc698b44ca8ebd6dba64ef533ded61)  |
| Unichain Mainnet | 0.01 USDC → WETH             | [Cron100 tick](https://reactscan.net/tx/0x92f880ee17e4031e2d3a3d88d970601e3c057c7be34a800b0be0442c709e2415) | [Dispatch](https://reactscan.net/tx/0x995963a9db7bb2cb0f1dc2ab4d395ff73fa6c22dde29e5f69147e38c32778421) | [Callback](https://uniscan.xyz/tx/0x3dadf77a4b3a2cc0c5649fc63956f74e402d1aca91a6ca7ef6154cc4c453e620)  |
| Base Mainnet     | 0.014 USDC → 0.004 USDC sent | [USDC transfer](https://basescan.org/tx/0xcad14ca206eb023823fb6f333df82ce2369fdf3bf541073fd1a06269f8b4da7a) | [Dispatch](https://reactscan.net/tx/0x125f8f98f49f35276c5052a10b8e4298157f17fc322fe7fee9fd408a04df41c1) | [Callback](https://basescan.org/tx/0x140942bd3bee96d3af337f633d4570ac3bc91a6dc843507e020b30291425f367) |
| Base Mainnet     | 0.006 USDC → 0.002 USDC sent | [USDC transfer](https://basescan.org/tx/0xd77b866ce175302c7a3e137c767be58cb64a77dab1f4e78698d8aadfa8eaddb8) | [Dispatch](https://reactscan.net/tx/0xbc048752c383c390c79305033e5bb9fddb9f36860559397fc018b1d04f8716f7) | [Callback](https://basescan.org/tx/0x212d5eea4703c55c19e2b95ee0bc6d23087267324de4735be288eddf7e071296) |
| Base Mainnet     | 0.01 USDC → WETH             | [Cron100 tick](https://reactscan.net/tx/0x98ea97d4e0ce5d1e2beb79ed23883d25ea901c77c351b4320f03da2ac8073be7) | [Dispatch](https://reactscan.net/tx/0x6953dc6edf19051e2547a9227cb70f57bf188e2c526ffc8f9710adbcbfb70938) | [Callback](https://basescan.org/tx/0xed4037e3d1f38abaa36ff738e59210ff63acb1d1ebd6cb95cacc4f74f812f118) |

### Testnet receipt trails

#### Active deployment · November 28, 2026

The two payout branches and scheduled buys ran on both settlement chains through Reactive Lasna. For scheduled buys, `Cron100` wakes the Agent and the signed schedule is evaluated using timestamps.

| Settlement chain | Observed outcome                 | Origin                                                                                                                         | Reactive Lasna                                                                                                | Settlement                                                                                                                | Wallet-free proof                                                                                                                      |
| ---------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Unichain Sepolia | 1.20 USDC → 0.20 USDC            | [USDC transfer](https://unichain-sepolia.blockscout.com/tx/0x1bfa7efa7581d91e2d94d7a34ad09febf9444daacb430c9d09ca81b1cc8dbaa0) | [Dispatch](https://lasna.reactscan.net/tx/0xdd7e74fe0b75d7664133eb92ec3cf5ebb78f4d5687f16f76c8b01f45d7fcba3b) | [Callback](https://unichain-sepolia.blockscout.com/tx/0xa149f9cffbff4b1ed121e6d581b95c92dc7506b1d65403fa7d3e2d68bd64bf1a) | [Run details](https://rulebook-chi.vercel.app/runs/0xfde2a4ef2a2dbebae6417c14112ef7ab6626867c7da52fd50d784e71aac57309?network=testnet) |
| Unichain Sepolia | 0.60 USDC → 0.05 USDC            | [USDC transfer](https://unichain-sepolia.blockscout.com/tx/0x75d0b26732f5e4f9ddb640a7ee2169525ec95ea2ef1c6914b269af8e76d69a46) | [Dispatch](https://lasna.reactscan.net/tx/0xa166964d47ce14f07ee89b25788ce07e2d38e1dca4bf8457938e835686506964) | [Callback](https://unichain-sepolia.blockscout.com/tx/0xf521d0901b6c18bcc9f052f5d0f1e5dc7007b59b92bc68b19a9075d50dfdaab6) | [Run details](https://rulebook-chi.vercel.app/runs/0xfa496fb75cc35521f8bdc9baf81a48ec3553d8a2c60202d889fea014d603f0de?network=testnet) |
| Unichain Sepolia | Scheduled buy · 0.20 USDC → WETH | [Cron100 tick](https://lasna.reactscan.net/tx/0xd969804a28d0729b3516e1b6dfd05a9ca1704ab2dccc5c1258eaa1646256b3be)              | [Dispatch](https://lasna.reactscan.net/tx/0x9e73beaf15f223dc28c69012153a719a88e6927ebbc7038723402977a223f9a5) | [Callback](https://unichain-sepolia.blockscout.com/tx/0x5daade087d192861151065e47de8949cfdf8c7caa2e113c0b209737aa501dd61) | [Run details](https://rulebook-chi.vercel.app/runs/0xfffe69f8cdaa1d23532aa4e11501b73f3a2092f25d62fdc0665477a9e04ba1af?network=testnet) |
| Base Sepolia     | 1.20 USDC → 0.20 USDC            | [USDC transfer](https://base-sepolia.blockscout.com/tx/0x999e3d77a3f29bffbf82e467fd2b6878eb1d2e798c73f21faec03cf202b6590d)     | [Dispatch](https://lasna.reactscan.net/tx/0x9b5d8bf8f123e12451af1b13331d812a9888cd1ae50f43812a000c20cf6ada94) | [Callback](https://base-sepolia.blockscout.com/tx/0x28de738bf14c5a7b7b75787eb7dda7b445c94231379567d6cde3b4339577019e)     | [Run details](https://rulebook-chi.vercel.app/runs/0xcc86135b1643f348db86320d7d10cc5c92f34e16fa8bc7b50f682fdbd558bb07?network=testnet) |
| Base Sepolia     | 0.60 USDC → 0.05 USDC            | [USDC transfer](https://base-sepolia.blockscout.com/tx/0xfae706f05380beb2d83373338acd306034ad8919548b9999b9f824dd48a2c516)     | [Dispatch](https://lasna.reactscan.net/tx/0x2ad87442ff7710b450a9fc1c4aece3e1ed75ecfe84328c1df9b6372dfaec5f33) | [Callback](https://base-sepolia.blockscout.com/tx/0xe01a2cd900297c089b7ceece86c117a98de01083b5a1b3d40b022083a9485dad)     | [Run details](https://rulebook-chi.vercel.app/runs/0xc19cb6b78609c87e0eb011589c0fd80fb9544d6fa7ca9cd524da924a8c644083?network=testnet) |
| Base Sepolia     | Scheduled buy · 0.20 USDC → WETH | [Cron100 tick](https://lasna.reactscan.net/tx/0x5b54f6f4496906e10ce397c713709d11d76860582d25526578b8ec981789c880)              | [Dispatch](https://lasna.reactscan.net/tx/0x176c1eb3026b464a6cbf2e66d18c7fe60db58792249603d8e58add100989055a) | [Callback](https://base-sepolia.blockscout.com/tx/0xdbd106931705b3bd602af3f450c48f8cc4d878f0c980a1358d373d9c0390119e)     | [Run details](https://rulebook-chi.vercel.app/runs/0xc2bd27dd53053da6eb65c0379216aa06dc5c9e5332db294a73fc715a10c11477?network=testnet) |

## Try it

| Do                                                                                                                                              | See                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [Watch the 90-second demo](docs/demo/rulebook-buildathon.mp4)                                                                                   | Follow a rule from the canvas and approval review to a recorded testnet callback.                         |
| [Build an income sweep](https://rulebook-chi.vercel.app/workflows/new?network=testnet)                                                          | Set amounts and a recipient, view the branching logic, and review the program before connecting a wallet. |
| [Open a confirmed run](https://rulebook-chi.vercel.app/runs/0xfde2a4ef2a2dbebae6417c14112ef7ab6626867c7da52fd50d784e71aac57309?network=testnet) | Inspect the origin event, Reactive dispatch, and settlement receipts without a wallet.                    |
| [Run a workflow with your own wallet](docs/workflows.md#run-your-first-income-sweep)                                                            | Set up the Agent and Vault, fund testnet credit, authorize the workflow, and send a test payment.         |

## Reproduce it from a clone

Use Node.js 24 and Foundry 1.9.0. Run these commands from the repository root.

```sh
git submodule update --init --recursive
npm ci
npx playwright install chromium
npm run verify
```

| Check                   | What it covers                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm test -w contracts` | Foundry tests for authorization, trigger dispatch, replay protection, spending caps, and settlement.             |
| `npm test`              | Shared program encoding and validation, the read API and indexer, and frontend behavior.                         |
| `npm run verify`        | Repository gate covering formatting, design and secret checks, contract verification, builds, and browser tests. |

For a local app, configure the [backend](backend/.env.example) and [frontend](frontend/.env.example) using the [testnet deployment record](deployments/workflows-v2.json). Then run `npm run build -w packages/shared` and `npm run dev`. See the [release runbook](docs/runbooks/production-release.md) for database and indexer configuration.

The repo uses npm workspaces for contracts, the shared package, backend, and frontend. The shared package must be built before starting the app from a fresh checkout. After a contract ABI changes, run `forge build --root contracts`, `npm run generate -w packages/shared`, then `npm run build -w packages/shared`. Keep the Solidity and TypeScript chain configurations aligned. [Foundry dependency pins](contracts/foundry.lock) · [Solidity configuration](contracts/src/chain/ChainConfig.sol) · [TypeScript configuration](packages/shared/src/chains.ts)

## Deployed contracts

| Network                    | Contract role | Factory address                                                                                                                            | Factory transaction                                                                                                       | Proof contract                                                                                                                             |
| -------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Reactive Mainnet (`1597`)  | Agent factory | [`0x835e1185187d75d71ff235f1b9f1cf44e82b713f`](https://reactscan.net/address/0x835e1185187d75d71ff235f1b9f1cf44e82b713f)                   | [Creation](https://reactscan.net/tx/0xe1154ebc2b262b5af25940d07994db228ab8c6c109ed9cff8dfe26b5524d7264)                   | [`0x68F69958dadd623D451aa7F0E3039a212Da3f275`](https://reactscan.net/address/0x68F69958dadd623D451aa7F0E3039a212Da3f275)                   |
| Unichain Mainnet (`130`)   | Vault factory | [`0x574bd216f4b19fec19df0d37d5dc399518452000`](https://uniscan.xyz/address/0x574bd216f4b19fec19df0d37d5dc399518452000)                     | [Creation](https://uniscan.xyz/tx/0x926acfa386689821ce9fa0070a3e09ef02cc8a54fbdad3c3d94b0fe0645d705a)                     | [`0xbb09d647Ebc2BC104E6E550122C489C4531a7bF0`](https://uniscan.xyz/address/0xbb09d647Ebc2BC104E6E550122C489C4531a7bF0)                     |
| Base Mainnet (`8453`)      | Vault factory | [`0x4ffaff13393e73e775c2d3160bc8036ba45123d5`](https://basescan.org/address/0x4ffaff13393e73e775c2d3160bc8036ba45123d5)                    | [Creation](https://basescan.org/tx/0x2efc2de62b9a0008b40b76a4726e36e5cb7d23310685e3c4e7ba8b5a6395d8a0)                    | [`0x4DdF336d9c12E390A541F43F2e222953fbb749fe`](https://basescan.org/address/0x4DdF336d9c12E390A541F43F2e222953fbb749fe)                    |
| Reactive Lasna (`5318007`) | Agent factory | [`0xe8779e7c2eef222d8df44191ef1a7993df5778bf`](https://lasna.reactscan.net/address/0xe8779e7c2eef222d8df44191ef1a7993df5778bf)             | [Creation](https://lasna.reactscan.net/tx/0x0fd13fd16bb54f2b1396f4f269cf7315180146c47acce4905b1bfd539d439c22)             | [`0x026B69EBF52aE7F0568B544A41B805bdcfa9746a`](https://lasna.reactscan.net/address/0x026B69EBF52aE7F0568B544A41B805bdcfa9746a)             |
| Unichain Sepolia (`1301`)  | Vault factory | [`0x273f4b5ed558326ac3355a84f5f60e291c7db6d6`](https://unichain-sepolia.blockscout.com/address/0x273f4b5ed558326ac3355a84f5f60e291c7db6d6) | [Creation](https://unichain-sepolia.blockscout.com/tx/0x66fad58a7add12ed3f20e5c04798df752da0e6453177ea24e9ac2df0071926e8) | [`0xb814D7C2246903AAf83767e07EC0660508483c52`](https://unichain-sepolia.blockscout.com/address/0xb814D7C2246903AAf83767e07EC0660508483c52) |
| Base Sepolia (`84532`)     | Vault factory | [`0x5a7c7c075a0cc782c5f6167f2344e83b00937851`](https://base-sepolia.blockscout.com/address/0x5a7c7c075a0cc782c5f6167f2344e83b00937851)     | [Creation](https://base-sepolia.blockscout.com/tx/0x319f930faf3d392a500934dc82beaf1978ec66e9bdc0adfabfc7f49cfc88a4f2)     | [`0x8B343a19Ba9c3E53c8eCd968F525e8edB5f24e31`](https://base-sepolia.blockscout.com/address/0x8B343a19Ba9c3E53c8eCd968F525e8edB5f24e31)     |

The hosted builder supports both Testnet and Mainnet. The testnet walkthrough uses Lasna, and the recorded real-USDC proof uses Reactive Mainnet. [Mainnet source revision](https://github.com/zaikaman/Rulebook/tree/8374e68e876c0a06ffdfa9802620feb29c26cd28/contracts/src/workflow/v2) · [Active testnet source revision](https://github.com/zaikaman/Rulebook/tree/7eb7cc9506f6e07557a4377501936d79b5bb2dc3/contracts/src/workflow/v2) · [Testnet deployment record](deployments/workflows-v2.json) · [Mainnet deployment record](deployments/workflows-v2-mainnet.json) · [Mainnet release smoke](deployments/workflows-v2-mainnet-smoke.json)

## Contents

- [Verify the mainnet settlement from public RPC](#verify-the-mainnet-settlement-from-public-rpc)
- [Try your own income sweep](#try-your-own-income-sweep)
- [Track fit](#track-fit)
- [How the workflow moves across chains](#how-the-workflow-moves-across-chains)
- [How spending and retries work](#how-spending-and-retries-work)
- [Authorization and failure behavior](#authorization-and-failure-behavior)
- [What the evidence covers](#what-the-evidence-covers)
- [Testing and verification](#testing-and-verification)
- [Project structure](#project-structure)
- [Status and limitations](#status-and-limitations)

## Verify the mainnet settlement from public RPC

The three explorer links above are sufficient for a manual check. This read-only example uses the same event ABIs as the app to verify the underlying transactions. Run it from the repository root after `npm ci` and `npm run build -w packages/shared`. Save the snippet as `verify-sweep.mjs` and run `node verify-sweep.mjs`.

It checks that the Agent dispatched from the exact origin log, that the authorized callback proxy delivered the matching Vault outcome, and that the callback itself paid the configured recipient. It reads public RPCs and needs no wallet or application credentials.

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

A successful callback transaction receipt and a confirmed Rulebook outcome answer different questions. The first proves that the proxy transaction completed. The second proves what the Vault decided. The ERC-20 log proves the asset, amount, and recipient. [Receipt and source guide](docs/submission-evidence.md#trace-a-receipt-through-the-code)

## Try your own income sweep

### Review a draft in the hosted builder

1. Open [New workflow](https://rulebook-chi.vercel.app/workflows/new?network=testnet) and select **Income sweep**.
2. Choose **Unichain Sepolia** and enter these values.

   | Field                     | Value                  |
   | ------------------------- | ---------------------- |
   | Minimum payment           | 1.00 USDC              |
   | USDC to send              | 0.20 USDC              |
   | Smaller payment threshold | 0.25 USDC              |
   | Smaller sweep amount      | 0.05 USDC              |
   | Recipient                 | An address you control |

3. Open the canvas. The first check chooses between the larger payout and the Otherwise path. The Otherwise path tests the smaller amount and falls through to a skip below 0.25 USDC.
4. Open **Review workflow**. Check the settlement network, recipient, branches, and 0.20 USDC maximum per run. Set a 1.00 USDC weekly budget if you want to follow the demo exactly.

### Activate and settle with testnet funds

1. Open **Account & Vault**. Create the Agent on Lasna, create the Vault on the settlement chain, and link them. Existing accounts continue from the missing step.
2. Fund the Agent’s watching credit on Lasna and the Vault’s callback credit on the settlement chain. Keep testnet gas in the signing wallets for setup and transfers.
3. Approve the Vault transaction and then enable the Agent. Wait for **Waiting for a payment** before sending.
4. Send 1.20 test USDC to the Vault from a second wallet. Use the configured [Unichain Sepolia test USDC](https://sepolia.uniscan.xyz/address/0x31d0220469e10c4E71834a79b1f276d740d3768F).
5. Open **Activity**, inspect the selected path, and open **Public proof**. Try 0.60 test USDC from the same payer to see the smaller branch.
6. Pause the rule when finished. Confirm the Vault revocation and Agent disable transactions, then withdraw any remaining principal.

If Activity shows a pending run, open the proof and check which step is present. An origin transfer can exist before the dispatch is indexed, and a dispatch can exist before settlement is indexed. The explorer links let you inspect the receipts directly. [Full walkthrough and troubleshooting](docs/workflows.md#run-your-first-income-sweep)

## Track fit

| Criterion   | What to inspect in Rulebook                                                                                                                                                                                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Execution   | The [mainnet trail](#mainnet-proof) ends with an actual 0.20 USDC transfer. The [testnet trails](#testnet-receipt-trails) cover two payment branches and scheduled buys on two settlement chains.                                                                                                            |
| Integration | The [Agent dispatch](https://reactscan.net/tx/0xbedbe8c898b1bf4a824eb39b32e3f390ebbcb0f1b237b025e08464b13dc156c5) carries the source log into a Reactive callback that calls the user’s Vault.                                                                                                               |
| Usefulness  | An irregular payment can fund a separate savings wallet as soon as it arrives. The owner chooses the recipient, amounts, and spending ceilings and can stop the rule from the workspace.                                                                                                                     |
| Craft       | The [captioned demo](docs/demo/rulebook-buildathon.mp4), [wallet-free run](https://rulebook-chi.vercel.app/runs/0xfde2a4ef2a2dbebae6417c14112ef7ab6626867c7da52fd50d784e71aac57309?network=testnet), and [reproduction commands](#reproduce-it-from-a-clone) let judges start at different levels of detail. |

[Official judging criteria](https://blog.reactive.network/reactive-omni-buildathon-thirty-days-to-find-out-what-one-second-buys/#how-judging-works)

## How the workflow moves across chains

```mermaid
sequenceDiagram
    actor Owner
    actor Payer
    participant T as USDC on Unichain or Base
    participant V as Unichain or Base Vault
    participant S as Reactive system
    participant A as Reactive Agent
    participant P as Destination callback proxy

    Owner->>V: Authorize the program and spending limits
    Owner->>A: Enable the same program
    A->>S: Subscribe to matching logs
    Payer->>T: Transfer USDC to the Vault
    T-->>S: Transfer log names the Vault
    S->>A: Deliver the USDC Transfer log
    A->>S: Request callback with the origin identity
    S->>P: Deliver the callback
    P->>V: Execute with the Agent address
    V->>V: Evaluate the signed path and record the outcome
```

### Author the program

A workflow has a trigger, branches, and ordered actions. It also carries the origin chain, settlement chain, spending caps, and optional expiry. The frontend and contracts validate the same program format. The Vault stores the authorized program, and the Agent stores the enabled program. A program hash ties the two copies to the callback.

| Part        | Income sweep example                                                  |
| ----------- | --------------------------------------------------------------------- |
| Trigger     | USDC transfer into the chosen Vault from an eligible sender           |
| First check | Incoming amount is at least 1.00 USDC                                 |
| Yes         | Send 0.20 USDC to the configured address                              |
| Otherwise   | If the amount is at least 0.25 USDC, send 0.05 USDC. Otherwise, skip. |
| Settlement  | The Vault on the same chain as the payment                            |
| Limits      | 0.20 USDC per run and an optional weekly budget                       |

The following example produces the same two-branch recipe using the package that the frontend ships. Save it as `encode-sweep.mjs` in the repository root, pass a recipient as the first argument, and run it after building `packages/shared`.

```js
import { createWorkflowV2Recipe, encodeWorkflowV2 } from '@rulebook/shared';
import { getAddress, keccak256 } from 'viem';

if (!process.argv[2]) {
  throw new Error('Pass the recipient address as the first argument.');
}

const recipient = getAddress(process.argv[2]);
const program = createWorkflowV2Recipe(
  'income-sweep',
  {
    minimumPaymentUsdc: '1',
    sendUsdc: '0.20',
    smallPaymentUsdc: '0.25',
    smallSweepUsdc: '0.05',
    recipient,
  },
  { chain: 1301, originChain: 1301 },
);
const encoded = encodeWorkflowV2(program);
console.log({ programHash: keccak256(encoded), encoded });
```

The weekly budget is stored separately from the encoded program, so the Vault owner can change its limit without signing a new branch tree. [Recipe implementation](packages/shared/src/workflowV2Recipes.ts) · [Program validation](contracts/src/workflow/v2/WorkflowProgramV2.sol)

### Follow who signs what

| Call                                       | Who sends it                  | What it changes                                                                   |
| ------------------------------------------ | ----------------------------- | --------------------------------------------------------------------------------- |
| Factory `create`                           | Wallet owner                  | Creates the owner’s Agent on Reactive or Vault on the settlement chain.           |
| `linkVault`                                | Agent owner                   | Records which Vault should receive callbacks for a settlement chain.              |
| `authorize` or `authorizeWithWeeklyBudget` | Vault owner                   | Authorizes an exact program and epoch. The second form also stores weekly limits. |
| `enable` or `enableWithBudget`             | Agent owner                   | Enables the program and installs the Reactive subscriptions.                      |
| `react`                                    | Reactive system contract      | Delivers a matching origin log for evaluation.                                    |
| `execute`                                  | Destination callback proxy    | Supplies the Agent identity and run context to the Vault.                         |
| `revoke`, then `disable`                   | Vault owner, then Agent owner | Stops the Vault authorization and removes trigger subscriptions.                  |

The application reads deployment and run state through its API. The indexer records the dispatch and settlement events for Activity and the public proof page. The contracts execute the workflow as events arrive.

### Other recipes

| When you want to                       | Recipes                                                                                     | Typical trigger                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------- |
| Set aside income or automate a payment | Income sweep, recurring transfer, balance refill                                            | Vault transfer or cron tick         |
| Buy on a schedule or trade at a target | Scheduled buy, buy more on a dip, limit buy, take profit, trailing stop, price-band trading | Cron tick or pool event             |
| Watch a wallet or a market             | Large-transfer alert, price alert, price-range alert                                        | Token transfer or pool event        |
| Arrange a contingent payment           | Inactivity payout                                                                           | Cron and qualifying wallet activity |

For inactivity payouts, the owner configures the recipient and amount and confirms the rule explicitly. An on-chain check-in can clear the pending payout during the grace period. Cross-chain activity reaches the Vault through Reactive delivery. [Recipe behavior and constraints](docs/workflows.md)

## How spending and retries work

### Three balances

| Balance         | Asset                               | Where it is held                               | What draws from it                |
| --------------- | ----------------------------------- | ---------------------------------------------- | --------------------------------- |
| Vault principal | USDC or WETH                        | Owner’s Vault                                  | The actions in an authorized rule |
| Watching credit | REACT on Mainnet or lREACT on Lasna | Reactive system reserves for the Agent         | Matching trigger evaluations      |
| Callback credit | Destination-chain ETH               | Reactive callback proxy reserves for the Vault | Callback execution                |

Deposit principal and network credit from **Account & Vault**. The owner can withdraw principal from the Vault. Prepaid credit remains earmarked for its Agent or Vault. Use **Workflow costs** to inspect reserve estimates before activation. [Rulebook funding guide](docs/workflows.md) · [Reactive fee model](https://dev.reactive.network/economy)

### Per-run and weekly limits

Each run is evaluated against its signed per-run caps. A configured weekly limit counts spending across runs, separately for USDC and WETH. The Vault updates the count on successful settlement. The settlement chain’s timestamp determines the week, beginning Monday at 00:00 UTC.

Consider the example program with a 0.25 USDC weekly limit. A 1.20 USDC payment can spend 0.20. A 0.60 USDC payment can spend the remaining 0.05. A later 1.20 USDC payment would exceed the same week’s limit. This example describes the contract behavior covered by the budget tests.

### When an event must wait

- **A scheduled or price rule is already blocked.** The Agent can remove its trigger subscriptions while a known budget limit blocks spending. It keeps the relevant feedback subscriptions and can resume after the budget admits the rule.
- **A payment cannot fit the weekly limit.** The Agent can park the matching payment path in a bounded queue. Later retries retain the original transaction and log index.
- **Budget changes while a callback is in flight.** The Vault checks its own current budget during settlement. A rejected payment or transfer can be requeued through settlement feedback.
- **A swap or transfer cannot complete.** The Vault records the outcome and rolls back spending for the failed attempt. The same origin cannot pay twice.

The queue holds at most eight waiting events per workflow. Disabling or replacing the workflow clears the waiting list. [Weekly budget design and test matrix](docs/runbooks/weekly-budgets.md)

## Authorization and failure behavior

The mainnet and testnet examples exercise the normal callback path. The Foundry suite separately checks rejection paths and state transitions.

| Situation                               | Behavior                                                                                     | Source                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Callback arrives from another sender    | The Vault checks the callback proxy and the linked Agent.                                    | [Vault entry point](contracts/src/workflow/v2/WorkflowVaultV2.sol)                 |
| The program changed after a dispatch    | The Vault checks the authorized hash and epoch at settlement.                                | [Vault settlement module](contracts/src/workflow/v2/WorkflowVaultSettlementV2.sol) |
| The same origin is delivered again      | An already settled payment cannot move funds a second time.                                  | [Workflow integration tests](contracts/test/integration/WorkflowV2.t.sol)          |
| The owner deposits into their own Vault | Owner deposits are excluded from income sweep payment handling.                              | [Agent reaction module](contracts/src/workflow/v2/WorkflowAgentReactV2.sol)        |
| A later action would exceed a cap       | Settlement rolls back the attempted path and records the outcome.                            | [Weekly budget tests](contracts/test/integration/WorkflowWeeklyBudget.t.sol)       |
| A wallet approves a new implementation  | The owner can opt in to a factory-approved upgrade while keeping the Agent or Vault address. | [Upgrade design](docs/decisions/0003-opt-in-uups-upgrades.md)                      |

### Operating bounds

| Bound                                            | Value                                    |
| ------------------------------------------------ | ---------------------------------------- |
| Active workflows per Agent                       | 4                                        |
| Program size                                     | Up to 15 nodes                           |
| Checks and actions per path                      | Up to 3 of each                          |
| Queued payment or transfer events                | Up to 8 per workflow                     |
| Gas requested for a standard settlement callback | 1,200,000                                |
| Standard callback payload lifetime               | 10 minutes                               |
| Weekly spend reset                               | Monday at 00:00 UTC on the Vault’s clock |

[Agent storage constants](contracts/src/workflow/v2/WorkflowAgentStorageV2.sol) · [Vault storage constants](contracts/src/workflow/v2/WorkflowVaultStorageV2.sol) · [Program bounds](contracts/src/workflow/v2/WorkflowProgramV2.sol)

### Read a current Vault directly

These commands use the public RPC and the deployed Unichain Mainnet Vault. They read the owner and linked Agent, and work with Foundry’s `cast` installed.

```bash
RPC=https://mainnet.unichain.org
VAULT=0xbb09d647ebc2bc104e6e550122c489c4531a7bf0

cast call "$VAULT" 'owner()(address)' --rpc-url "$RPC"
cast call "$VAULT" 'agent()(address)' --rpc-url "$RPC"
```

## What the evidence covers

| Evidence                | Environment                                     | Scope                                                                                                                   |
| ----------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Mainnet income sweep    | Reactive Mainnet and Unichain Mainnet           | One recorded 1.20 USDC payment and one confirmed 0.20 USDC payout.                                                      |
| Mainnet release smoke   | Reactive Mainnet with Unichain and Base Mainnet | Both sweep branches and a scheduled buy on each settlement chain.                                                       |
| Income sweep branches   | Lasna with Unichain Sepolia and Base Sepolia    | Two payout amounts on each settlement chain.                                                                            |
| Scheduled buys          | Lasna with Unichain Sepolia and Base Sepolia    | One cron-driven USDC-to-WETH swap on each settlement chain.                                                             |
| Captioned demo          | Hosted testnet UI                               | Recipe setup, the approval review, and inspection of recorded receipts.                                                 |
| Local integration tests | Foundry                                         | Replays, rollback, spending ceilings, paused workflows, and cross-chain configuration under controlled test conditions. |

### Find the same run in three places

1. In the origin receipt, locate the token’s `Transfer` into the Vault or the Reactive cron event.
2. In the Agent receipt, find `Dispatched` and match the origin network, transaction hash, and log index.
3. In the callback, locate the Vault’s `Outcome` with that run ID. For a payment or swap, use the token transfer logs to confirm what moved.

A read-only proof page makes this trace easier to share. Its links point back to independently inspectable transactions. Use the explorer receipts to verify a particular token movement.

### Drafting and notifications

- **Rulewright** can turn a sentence into a workflow draft for review. The user still chooses the final program and authorizes it with their wallet.
- **Bookkeeper** answers questions about existing Rulebook data. The backend verifies a wallet-signed challenge and scopes tools to that session. The tools read contract state or indexed records. [Bookkeeper access and privacy](docs/assistant.md)
- **Telegram** can send low funding, inactivity and run notifications. The on-chain Agent and Vault handle execution, and the notification worker reports its result. [Telegram configuration](docs/runbooks/telegram-notifications.md)

## Testing and verification

Use the small commands below to inspect the behavior behind a specific claim. The full CI gate is `npm run verify`.

```sh
# Replay, income-sweep owner filtering, and retry against the original payment
forge test --root contracts \
  --match-test 'test(CronRoutesOnceAndSettlementIgnoresAReplay|OwnerFundingIsNeitherDispatchedNorSettledAsPayment|BudgetRaceRetriesWithNewAttemptAndSettlesOriginOnlyOnce)'

# Weekly cap, edit, rollback, and paused-watch behavior
forge test --root contracts --match-contract WorkflowWeeklyBudgetTest

# Settlement and chain configuration for Base and Unichain
forge test --root contracts --match-contract WorkflowMainnetV2Test

# Browser flow for building a workflow and inspecting evidence
npx playwright test workflow-builder.spec.ts workflow-verification-v2.spec.ts workflow-proof-latency.spec.ts
```

The local contract tests exercise real Rulebook contracts with controlled system and callback calls. The browser checks drive the app in a local test environment. For configured token, pool, and oracle behavior on forked mainnet state, run the fork suite separately from a POSIX shell.

```sh
FOUNDRY_PROFILE=fork forge test --root contracts --match-contract WorkflowMainnetForkV2Test
```

| Layer                      | What the tests check                                                                        | Source                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Program                    | Validation of connected branches, bounded paths, amounts, and supported chain combinations  | [Program parser tests](contracts/test/integration/WorkflowV2.t.sol)                    |
| Authorization              | Owner operations, Agent and Vault linking, opt-in upgrades, and a new epoch after rebinding | [Upgrade and repair tests](contracts/test/integration/WorkflowV2UpgradeAndFixes.t.sol) |
| Settlement                 | Amount-based branches, matching callback identity, and one successful payout per origin     | [Settlement tests](contracts/test/integration/WorkflowV2.t.sol)                        |
| Budgets                    | Independent asset ceilings, atomic rollback, reset boundaries, and retry admission          | [Weekly budget tests](contracts/test/integration/WorkflowWeeklyBudget.t.sol)           |
| Mainnet market assumptions | Swap bounds and callback gas on forked state                                                | [Mainnet fork tests](contracts/test-fork/WorkflowMainnetForkV2.t.sol)                  |
| App and API                | Builder, approvals, activity, read-only proof, and network routing                          | [Browser tests](frontend/e2e/) · [Backend tests](backend/test/)                        |

### Check the active testnet factory record

After building the contracts, the strict deployment check compares the recorded factories and their components with the compiled artifacts and live on-chain bytecode. It also checks that the local application configuration agrees with the deployment record when those settings are present.

```sh
forge build --root contracts
npm run check:deployments -- --require-artifacts --base
```

The same deployed contract addresses are listed above for manual inspection. [Testnet deployment procedure](deployments/README.md#deploy-and-verify-a-testnet-candidate) · [CI workflow](.github/workflows/ci.yml)

## Tech stack

| Layer                  | Tools                                                                  |
| ---------------------- | ---------------------------------------------------------------------- |
| Contracts              | Solidity 0.8.29, Foundry, OpenZeppelin, Reactive contract interfaces   |
| Blockchain integration | Reactive Omni, Unichain, Base, viem, wallet-signed authorizations      |
| Frontend               | React, TypeScript, Vite, wagmi, React Flow                             |
| Backend                | Fastify, TypeScript, Supabase/PostgreSQL, a cross-chain indexer        |
| Verification           | Foundry integration and fork tests, Vitest, Playwright, GitHub Actions |

## Project structure

| Path                                                                                                                                                                           | What lives there                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| [Solidity contracts](contracts/src/workflow/v2/) · [Foundry tests](contracts/test/)                                                                                            | Agents, Vaults, factories, program validation, and settlement.                |
| [Shared package](packages/shared/) · [Frontend workflows](frontend/src/workflows/)                                                                                             | The recipe catalog, program encoder, canvas, review screen, and proof viewer. |
| [Backend workflows](backend/src/workflows/)                                                                                                                                    | The indexer and API that link origin, dispatch, and settlement receipts.      |
| [Testnet deployment records](deployments/workflows-v2.json) · [Testnet smoke record](deployments/workflows-v2-smoke.json) · [Submission evidence](docs/submission-evidence.md) | Source revisions, addresses, and receipt hashes.                              |

## Built during the buildathon

Rulebook was built for **Set It and Forget It**. The first repository commit is dated **November 16, 2026**, within the event window. [Repository history](https://github.com/zaikaman/Rulebook/commits/main/) · [Buildathon brief](https://blog.reactive.network/reactive-omni-buildathon-thirty-days-to-find-out-what-one-second-buys/)

## Status and limitations

- The video walkthrough uses Testnet. The featured real-USDC sweep ran on Unichain Mainnet through Reactive Mainnet. The release smoke records both sweep branches and a scheduled buy on Unichain and Base Mainnet. [Mainnet release smoke](deployments/workflows-v2-mainnet-smoke.json)
- A live workflow needs watching credit for its Agent and callback credit for its Vault. The Vault principal used for an action is a separate balance. Reactive holds prepaid credit for future fees. [Funding and pause controls](docs/workflows.md)

## License

[MIT](LICENSE)
