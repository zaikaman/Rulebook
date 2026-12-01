# Income sweep demo

Start with the wallet-free Unichain Mainnet proof. A **1.20 USDC** payment reached the Vault, and the Vault sent **0.20 USDC** to savings. Then compare the smaller branch on Testnet, where **0.60 USDC** triggered a **0.05 USDC** payout. [Inspect the live income sweep](https://rulebook-chi.vercel.app/runs/0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca?network=mainnet) · [See the second branch](https://rulebook-chi.vercel.app/runs/0xfa496fb75cc35521f8bdc9baf81a48ec3553d8a2c60202d889fea014d603f0de?network=testnet)

## Video walkthrough

The **2:48** video follows a separate Testnet run from wallet setup through its confirmed payout. [Watch the captioned demo](https://www.youtube.com/watch?v=nt2Qpk1_H1Q)

- **0:18 · Set up the wallet.** Create a Vault on Unichain Sepolia and an Agent on Reactive Lasna. Fund watching credit, callback credit, and the Vault’s test USDC. [Watch setup](https://www.youtube.com/watch?v=nt2Qpk1_H1Q&t=18s)
- **0:51 · Draft with Rulewright.** Ask for a 0.20 USDC payout at or above 1 USDC and a 0.05 USDC payout at or above 0.25 USDC. Review the draft and apply it to the canvas. [Watch drafting](https://www.youtube.com/watch?v=nt2Qpk1_H1Q&t=51s)
- **1:29 · Test the three paths.** Preview the larger payout, the smaller payout, and **Do nothing**. [Watch the simulator](https://www.youtube.com/watch?v=nt2Qpk1_H1Q&t=89s)
- **1:46 · Review and activate.** Check the recipient and the 0.20 USDC per-run cap. Authorize the Vault on Unichain Sepolia, then enable watching on Reactive Lasna. [Watch approval](https://www.youtube.com/watch?v=nt2Qpk1_H1Q&t=106s)
- **2:02 · Send a payment and inspect the proof.** Send 1.20 test USDC from another wallet. Follow the payment and Reactive dispatch from Activity, then open the settlement receipt to see the 0.20 USDC payout. [Watch the live payout](https://www.youtube.com/watch?v=nt2Qpk1_H1Q&t=122s)

[Try the income sweep](https://rulebook-chi.vercel.app/workflows/new?recipe=income-sweep&network=testnet) · [Run your own income sweep](../workflows.md#run-your-first-income-sweep) · [Trace a receipt through the code](../submission-evidence.md#trace-a-receipt-through-the-code)
