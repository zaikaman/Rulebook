# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Rulebook serves wallet users who want to set up and manage their own on-chain rules and automations. They may know how to connect a wallet and approve a transaction while having little or no experience deploying contracts or running bots. Typical jobs include scheduling a recurring buy, setting a price threshold or trailing stop, automating an income sweep, refilling balances, setting an inactivity payout, receiving Telegram alerts, or using a public workflow as a starting point.

## Product Purpose

Rulebook is a no-code builder for personal on-chain automations. Users choose a recipe or build from a visual canvas, configure branching checks and actions, review what the workflow will do in clear English sentences, and approve it through their wallet. They can return to inspect active workflows, track executions, pause or adjust weekly spending budgets, and verify outcomes on-chain without relying on an intermediary or developer.

## Positioning

Each workflow maps to an on-chain program signed by the user. A wallet-owned Agent, deployed as an ERC-1967 proxy, watches for events and timer ticks on Reactive. It dispatches a callback to the owner's Vault proxy on the selected settlement chain. The Vault holds principal, evaluates the final branch, and enforces per-run caps and weekly budgets before executing actions. Wallet owners choose whether to adopt factory-approved implementations for their proxies. The indexer tracks chain activity for run history and public proof.

## Operating Context

- The hosted builder supports Testnet (Reactive Lasna, Unichain Sepolia, and Base Sepolia) and Mainnet (Reactive Mainnet, Unichain, and Base). Users fund their own setup, monitoring, execution, and trades.
- Within each environment, the same wallet configures the Agent on Reactive and authorizes settlement on its Vaults. A supported trigger can watch an origin chain separately from the settlement chain.
- Account setup resumes seamlessly when one contract already exists. Account and Vault views display watching credit, execution credit, and vault principal separately.
- Execution proof tracks the origin event, Reactive evaluation, and destination settlement transaction. Public proofs can be shared and inspected without connecting a wallet.
- During an API outage, the workspace can read on-chain workflows and Marketplace listings through RPC and continue wallet-authorized actions. [Network endpoints and outage behavior](docs/workflows.md#network-endpoints-and-backend-outages)
- Optional Telegram notifications deliver funding alerts, failure notices, inactivity warnings, and workflow updates directly to the user.

## Capabilities and Constraints

- Workflows are constructed on an interactive canvas with a node library of triggers, checks, and actions, or started from 13 curated recipes across trading, payments, and wallet safety. [Workflows documentation](docs/workflows.md)
- Each check can split execution into Yes and Otherwise paths, supporting up to 3 checks and 3 ordered actions per path (15 nodes total per program).
- An AI-powered Rulewright drafting assistant helps translate natural language requirements into validated workflow drafts without bypassing explicit wallet approval.
- Weekly spending budgets can be configured per asset (USDC and WETH) on the Vault, enforcing spending ceilings that reset every Monday at 00:00 UTC. [Weekly budgets runbook](docs/runbooks/weekly-budgets.md)
- Users can inspect, pause, resume, edit, adjust budgets, archive workflows, and restore them to the workflow list. Restored workflows keep their paused or completed status and their run history. Vault owners can withdraw principal while automations are paused.
- The Marketplace enables owners to publish verified workflows from their Agent's on-chain program hash. Others can copy them into drafts that keep the published per-run caps, leave weekly budgets blank, and clear payout recipients.
- Telegram integration provides background monitoring for low gas reserves, required check-ins, and execution outcomes. [Telegram notifications runbook](docs/runbooks/telegram-notifications.md)
- Bookkeeper answers questions about the selected account and network using read-only tools. [Bookkeeper documentation](docs/assistant.md)

## Brand Commitments

Use the name Rulebook. Existing product copy uses concrete examples and names the action, network, asset, and amount when they affect what a user is approving. Keep testnet status visible where users make decisions about wallets or funds. [Project README](README.md)

## Evidence on Hand

The submission includes 23 receipt trails from current deployments. Mainnet evidence covers three daily buys from one authorization, six scripted sweeps including a weekly-cap skip, and seven earlier runs. Testnet evidence covers six smoke runs and a queued payment that later settled. [Submission evidence](docs/submission-evidence.md)

## Product Principles

1. Make the workflow readable before it is signed. Use clear natural-language sentences and explicit values alongside the visual canvas. Keep the compiled contract call available for inspection.
2. Make wallet approvals predictable. Show the network, intended action, spending caps, and weekly limits before asking for approval.
3. Keep ownership, control, and costs legible. Show who can change or stop a workflow and which balance pays for each part of the execution.
4. Let users verify outcomes. Link to actual explorer receipts and explain when execution evidence is incomplete.

## Accessibility & Inclusion

Preserve keyboard operation for choosing workflow settings, navigating the node canvas, and entering amounts. Keep wallet review dialogs keyboard-accessible, with visible focus and Escape cancellation. Respect reduced-motion preferences and convey network and rule status in text. [Design-system browser checks](frontend/e2e/design-system.spec.ts)
