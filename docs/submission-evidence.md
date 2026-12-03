# Submission evidence

## Scheduled buys from one Mainnet authorization

A daily scheduled buy was enabled once in the hosted Rulebook builder. From December 1 to 3, the same workflow and authorization epoch settled three swaps of 0.10 USDC on Unichain Mainnet. Reactive Mainnet supplied the on-chain `Cron100` ticks. The owner sent no payments to trigger the buys.

Workflow ID `0xc29abb35b099c872ed5e45e249b326d617988b6025a7966ca3a52017a98c34cc`, authorization epoch `1`. For each row, match the `Cron100` transaction and log index to the Agent’s `Dispatched` event. Match its run ID to the Vault’s confirmed `Outcome` and check the USDC and WETH `Transfer` logs.

| Settlement (UTC)    | USDC spent | WETH received        | Reactive trigger                                                                                       | Reactive dispatch                                                                                       | Unichain callback                                                                                       | Public proof                                                                                                                    |
| ------------------- | ---------- | -------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-01 06:07:43 | 0.10       | 0.000058687653944566 | [Cron100](https://reactscan.net/tx/0x8801e1c3fb52369a3cb9bb744cabb87abd0ff56b2d252b12f88f8464d8c5c1ef) | [Dispatch](https://reactscan.net/tx/0x412401faf1da665512fd02391aed373c4d328afcff0f50aa6447278e27ca5980) | [Settlement](https://uniscan.xyz/tx/0xf211afba28d58fb7143e8e4cd23a616c9b46efb62d6f0630496371d0dd2d5974) | [Open](https://rulebook-chi.vercel.app/runs/0x7d164989164542ae58d3419ae5385906595dccf41cfb5c52d9a9073f3aa59348?network=mainnet) |
| 2026-12-02 06:07:51 | 0.10       | 0.000059697031437938 | [Cron100](https://reactscan.net/tx/0x0fc8f01daa0d0d0f2eec55eb7ffd3e4d4eefaf4bac0dd539bfd299012ae223f2) | [Dispatch](https://reactscan.net/tx/0x0a40db341278ab43b2f2f7ac0ace2ca7bc472ccf7adaa917c0de5f7ab2fceecb) | [Settlement](https://uniscan.xyz/tx/0xb7992911fa044403f42adf8849e3ca59d2457bbe2edde58e3e7d7f40d2c39efb) | [Open](https://rulebook-chi.vercel.app/runs/0x5684c78a70142e45ca3c66ef7d30a54dccc641a7ce25e39977187357ab95d0fc?network=mainnet) |
| 2026-12-03 06:07:19 | 0.10       | 0.000062993050327277 | [Cron100](https://reactscan.net/tx/0x0abd8a17f7ec5eeef57436428fc74b4baef5ca77f898586a5df65df6cca4bc72) | [Dispatch](https://reactscan.net/tx/0x63967039895d3259d8f1a78703bab969b5563446d94a545b01c75cbc06b5f254) | [Settlement](https://uniscan.xyz/tx/0x63083acb2990837eac29ff2914d57355d464c8ae6ea1cb265d294c4e24d1a129) | [Open](https://rulebook-chi.vercel.app/runs/0x21d895e1594fb9e968a1ea4cd35119deeb3099a5f784d152d82adadf0aa3c9da?network=mainnet) |

## Scripted Mainnet income sweeps

A separate payer wallet sent the six scripted test payments. Once each payment landed, Reactive Mainnet detected it and called the Unichain Vault. Five callbacks paid the configured recipient. The sixth recorded a weekly-cap skip and made no payout. The Vault still received that run’s incoming payment.

The December 2 batch started from a hosted cron request. The cron request started the test runner. The individual sweep callbacks were triggered by the on-chain payments. The rejected November 30 cron request returned HTTP 415 before the runner sent any transactions.

| Payment (UTC)       | What it proves           | Amount (USDC)        | Outcome     | Unichain origin                                                                                      | Reactive dispatch                                                                                       | Unichain callback                                                                                     |
| ------------------- | ------------------------ | -------------------- | ----------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 2026-11-29 09:09:12 | Payment-triggered payout | 0.10 in / 0.025 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0xb27d55bc14e47591766d26961dd16afc71f61af8a456d48a844a9633d2b7c78e) | [Dispatch](https://reactscan.net/tx/0xa484aa965f571154cec726bcb466c41c998adf4985619d62a725689124f755e8) | [Callback](https://uniscan.xyz/tx/0x950ba844b9a4accb75b8761a262d3b6ca844630e888796e03390ccbe73103211) |
| 2026-11-29 09:10:20 | Payment-triggered payout | 0.12 in / 0.030 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0x95e5c42ab24047a7cf8cb4c4d39f29f74f3b8119edd7419743f009137619a74d) | [Dispatch](https://reactscan.net/tx/0xbc4a110bed7cd2fdf32294a9740ed39fb607adf7420448990372abac84962022) | [Callback](https://uniscan.xyz/tx/0x14e67253b336ac638fc1d7140302ea4c8eeeb9a479f80640937100a21d3ae015) |
| 2026-12-01 05:03:00 | Payment-triggered payout | 0.14 in / 0.035 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0x157c78c238d1ca8c995d3bbae70c0c0eeffd5694d1dec6f9a31207ff079cbd03) | [Dispatch](https://reactscan.net/tx/0x2555fd61107b182ea5dce149c555046218e6d0cec0a3826d76571f2244b8bc24) | [Callback](https://uniscan.xyz/tx/0xd600a7db0924c1fc07de0b6d562ae7c1a10800332e91e9c62a0d565d5529cfe5) |
| 2026-12-01 05:03:43 | Payment-triggered payout | 0.16 in / 0.040 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0x0cc21bbbda14bc53435ef984f470973e76264f58cd8ecdaa8b3d20526ab97dcb) | [Dispatch](https://reactscan.net/tx/0xc7825905e6827a205b5c2df8e0bae6b333a4223cd642297715d8ef1176577dd8) | [Callback](https://uniscan.xyz/tx/0xb118f1bbbea769333107eb40be5a351beea3ccadb4d99e7f3a8e3c1897f907c7) |
| 2026-12-02 05:05:56 | Payment-triggered payout | 0.18 in / 0.045 paid | `CONFIRMED` | [Payment](https://uniscan.xyz/tx/0xd8bc27835aee1875eb7abe533759a5b80d8b9b7eae945121a8a716812c384278) | [Dispatch](https://reactscan.net/tx/0xf9f033d4ce534d16663f090a9900fbed2740a16c7d0edcc0e29127b047474bbb) | [Callback](https://uniscan.xyz/tx/0x5ea76d91bf602622d6c2414a65558ad8333fc1a118d10acb684763fb6c5602a6) |
| 2026-12-02 05:06:41 | Weekly cap enforced      | 0.11 in / 0 paid     | `SKIPPED`   | [Payment](https://uniscan.xyz/tx/0x9e9b658c407cde5f73bdd269b786f5cd5a136f929760672d391b22682dbb2a33) | [Dispatch](https://reactscan.net/tx/0x943cfddf6489f4e3e1cbb9cda1e9fc0fc597dbe722dd8181465d6d67de347339) | [Callback](https://uniscan.xyz/tx/0x611ce6a6a9310ed54cc048b86eb965087404c21c3371dfe473f370752c822efd) |

The scripted runs used **0.81 USDC in trigger payments** and paid out **0.175 USDC**. The batch journal recorded approximately **$0.881 gross through December 2 at 05:07 UTC**, including the trigger payments, scripted wallet gas, and fees drawn from the shared execution credits. Scripted wallet gas and shared Reactive execution fees totaled **15.586 REACT** by that checkpoint. The **0.30 USDC swapped for WETH** in the scheduled-buy proof is separate from the trigger payments.

The skip callback emitted `WeeklyBudgetExceeded()` (a planned 0.025 USDC payout against a 0.015 USDC weekly limit). Match each transfer and log index to `Dispatched`, then match the run ID to the Vault’s outcome.

## Mainnet income sweep

On November 28, 2026, a separate payer wallet sent 1.20 USDC to a Rulebook Vault on Unichain Mainnet. Reactive Mainnet detected the transfer and requested a callback. The callback confirmed the run and the Vault sent 0.20 USDC to the configured recipient. The workflow owner controlled the recipient for this demonstration.

| Step       | Network          | Receipt                                                                                                                                      | Block    |
| ---------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Origin     | Unichain Mainnet | [1.20 USDC into the Vault](https://uniscan.xyz/tx/0x3ef8d3f6b9f857b349e655b2e615a286658b33ec8820ea6a49f2b10ad49ec838)                        | 65124820 |
| Reaction   | Reactive Mainnet | [Agent dispatch](https://reactscan.net/tx/0xbedbe8c898b1bf4a824eb39b32e3f390ebbcb0f1b237b025e08464b13dc156c5)                                | 10721537 |
| Settlement | Unichain Mainnet | [Confirmed Vault callback and 0.20 USDC transfer](https://uniscan.xyz/tx/0x63737868a22d14643c94953666ad2bf90f3d4b25594f231f9814c57c52a02bc7) | 65124822 |

The Agent’s `Dispatched` event identifies the origin transaction and log index. The Vault’s `Outcome` event contains the same run ID and a confirmed status. The USDC `Transfer` in the callback receipt records the payout.

- Run ID `0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca`
- Workflow ID `0xae1301f6db96f39b91e03564b03cbd9495dd6b86fca9704cf613981c59bd3b3f`
- Program hash `0xc9d7f6d978ca54878294a584d07753fc3716aab467f992ad684dac251de21aee`

| Network                 | Factory                                                                                                                  | Contract that ran the workflow                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Reactive Mainnet (1597) | [`0x835e1185187d75d71ff235f1b9f1cf44e82b713f`](https://reactscan.net/address/0x835e1185187d75d71ff235f1b9f1cf44e82b713f) | [`0x68F69958dadd623D451aa7F0E3039a212Da3f275`](https://reactscan.net/address/0x68F69958dadd623D451aa7F0E3039a212Da3f275) |
| Unichain Mainnet (130)  | [`0x574bd216f4b19fec19df0d37d5dc399518452000`](https://uniscan.xyz/address/0x574bd216f4b19fec19df0d37d5dc399518452000)   | [`0xbb09d647Ebc2BC104E6E550122C489C4531a7bF0`](https://uniscan.xyz/address/0xbb09d647Ebc2BC104E6E550122C489C4531a7bF0)   |

The deployed bytecode was checked against the compiled artifacts from the recorded source revision. [Agent factory deployment](https://reactscan.net/tx/0xe1154ebc2b262b5af25940d07994db228ab8c6c109ed9cff8dfe26b5524d7264) · [Vault factory deployment](https://uniscan.xyz/tx/0x926acfa386689821ce9fa0070a3e09ef02cc8a54fbdad3c3d94b0fe0645d705a) · [Deployed source](https://github.com/zaikaman/Rulebook/tree/8374e68e876c0a06ffdfa9802620feb29c26cd28/contracts/src/workflow/v2)

## Base Mainnet deployment

The Base Mainnet (8453) Vault factory was deployed from the same source revision and passed the same bytecode and configuration checks. The release smoke below also confirms callbacks on Base Mainnet.

[Base Vault factory 0x4ffaff13393e73e775c2d3160bc8036ba45123d5](https://basescan.org/address/0x4ffaff13393e73e775c2d3160bc8036ba45123d5) · [Factory creation receipt](https://basescan.org/tx/0x2efc2de62b9a0008b40b76a4726e36e5cb7d23310685e3c4e7ba8b5a6395d8a0)

The Base Mainnet proof runs settled through Vault `0x4DdF336d9c12E390A541F43F2e222953fbb749fe`. [Base Mainnet proof Vault](https://basescan.org/address/0x4DdF336d9c12E390A541F43F2e222953fbb749fe)

## Mainnet release receipt trails

The release checks exercised both income-sweep branches and a scheduled USDC-to-WETH buy on each mainnet settlement chain. All amounts are real USDC. [Release smoke record](../deployments/workflows-v2-mainnet-smoke.json)

| Settlement chain | Observed outcome             | Origin                                                                                                      | Reactive Mainnet                                                                                        | Settlement                                                                                             |
| ---------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Unichain Mainnet | 0.035 USDC → 0.01 USDC sent  | [USDC transfer](https://uniscan.xyz/tx/0xf90ad71eb2329c208c3631a73f2ef2ecefaea021b6e7da997c7797086e27e404)  | [Dispatch](https://reactscan.net/tx/0xe778aa5adf73fcd8ee8688eed9c9ef341b8c7a4e7283acb91a0f9565525907ce) | [Callback](https://uniscan.xyz/tx/0xc81aba97d54cdfa469c8ce450603119d6f9c8d7a0bd263dea4d3f74c211b4859)  |
| Unichain Mainnet | 0.02 USDC → 0.005 USDC sent  | [USDC transfer](https://uniscan.xyz/tx/0x17f8bbc55545254cfdb41108ea5f1ff744a30193a54ef07a6256d1e4f497281a)  | [Dispatch](https://reactscan.net/tx/0xb68c696e6838b821810dff0c7156da8ea2c283aad5b56e6f18ac28c894c1be0f) | [Callback](https://uniscan.xyz/tx/0x0e09ab05e9e4180b29d15790da305b60f5fc698b44ca8ebd6dba64ef533ded61)  |
| Unichain Mainnet | 0.01 USDC → WETH             | [Cron100 tick](https://reactscan.net/tx/0x92f880ee17e4031e2d3a3d88d970601e3c057c7be34a800b0be0442c709e2415) | [Dispatch](https://reactscan.net/tx/0x995963a9db7bb2cb0f1dc2ab4d395ff73fa6c22dde29e5f69147e38c32778421) | [Callback](https://uniscan.xyz/tx/0x3dadf77a4b3a2cc0c5649fc63956f74e402d1aca91a6ca7ef6154cc4c453e620)  |
| Base Mainnet     | 0.014 USDC → 0.004 USDC sent | [USDC transfer](https://basescan.org/tx/0xcad14ca206eb023823fb6f333df82ce2369fdf3bf541073fd1a06269f8b4da7a) | [Dispatch](https://reactscan.net/tx/0x125f8f98f49f35276c5052a10b8e4298157f17fc322fe7fee9fd408a04df41c1) | [Callback](https://basescan.org/tx/0x140942bd3bee96d3af337f633d4570ac3bc91a6dc843507e020b30291425f367) |
| Base Mainnet     | 0.006 USDC → 0.002 USDC sent | [USDC transfer](https://basescan.org/tx/0xd77b866ce175302c7a3e137c767be58cb64a77dab1f4e78698d8aadfa8eaddb8) | [Dispatch](https://reactscan.net/tx/0xbc048752c383c390c79305033e5bb9fddb9f36860559397fc018b1d04f8716f7) | [Callback](https://basescan.org/tx/0x212d5eea4703c55c19e2b95ee0bc6d23087267324de4735be288eddf7e071296) |
| Base Mainnet     | 0.01 USDC → WETH             | [Cron100 tick](https://reactscan.net/tx/0x98ea97d4e0ce5d1e2beb79ed23883d25ea901c77c351b4320f03da2ac8073be7) | [Dispatch](https://reactscan.net/tx/0x6953dc6edf19051e2547a9227cb70f57bf188e2c526ffc8f9710adbcbfb70938) | [Callback](https://basescan.org/tx/0xed4037e3d1f38abaa36ff738e59210ff63acb1d1ebd6cb95cacc4f74f812f118) |

## Active testnet deployment

These are the contracts used in the November 28, 2026 testnet runs.

| Network          | Factory                                                                                                                                    | Contract that ran the workflow                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Reactive Lasna   | [`0xe8779e7c2eef222d8df44191ef1a7993df5778bf`](https://lasna.reactscan.net/address/0xe8779e7c2eef222d8df44191ef1a7993df5778bf)             | [`0x026B69EBF52aE7F0568B544A41B805bdcfa9746a`](https://lasna.reactscan.net/address/0x026B69EBF52aE7F0568B544A41B805bdcfa9746a)             |
| Unichain Sepolia | [`0x273f4b5ed558326ac3355a84f5f60e291c7db6d6`](https://unichain-sepolia.blockscout.com/address/0x273f4b5ed558326ac3355a84f5f60e291c7db6d6) | [`0xb814D7C2246903AAf83767e07EC0660508483c52`](https://unichain-sepolia.blockscout.com/address/0xb814D7C2246903AAf83767e07EC0660508483c52) |
| Base Sepolia     | [`0x5a7c7c075a0cc782c5f6167f2344e83b00937851`](https://base-sepolia.blockscout.com/address/0x5a7c7c075a0cc782c5f6167f2344e83b00937851)     | [`0x8B343a19Ba9c3E53c8eCd968F525e8edB5f24e31`](https://base-sepolia.blockscout.com/address/0x8B343a19Ba9c3E53c8eCd968F525e8edB5f24e31)     |

The factory record contains the deployment transactions, bytecode hashes, and source revision. The smoke record contains the run IDs and corresponding receipt hashes. [Factory record](../deployments/workflows-v2.json) · [Smoke record](../deployments/workflows-v2-smoke.json) · [Deployed source](https://github.com/zaikaman/Rulebook/tree/7eb7cc9506f6e07557a4377501936d79b5bb2dc3/contracts/src/workflow/v2)

## Complete transaction trails

Amounts are in test USDC. Each proof opens without a wallet. The three explorer links let you verify each step independently.

| Settlement network | Outcome                   | Origin event                                                                                                                   | Reactive Lasna                                                                                                      | Settlement                                                                                                                      | In Rulebook                                                                                                                           |
| ------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Unichain Sepolia   | 1.20 in, 0.20 sent        | [USDC transfer](https://unichain-sepolia.blockscout.com/tx/0x1bfa7efa7581d91e2d94d7a34ad09febf9444daacb430c9d09ca81b1cc8dbaa0) | [Lasna reaction](https://lasna.reactscan.net/tx/0xdd7e74fe0b75d7664133eb92ec3cf5ebb78f4d5687f16f76c8b01f45d7fcba3b) | [Vault callback](https://unichain-sepolia.blockscout.com/tx/0xa149f9cffbff4b1ed121e6d581b95c92dc7506b1d65403fa7d3e2d68bd64bf1a) | [Open proof](https://rulebook-chi.vercel.app/runs/0xfde2a4ef2a2dbebae6417c14112ef7ab6626867c7da52fd50d784e71aac57309?network=testnet) |
| Unichain Sepolia   | 0.60 in, 0.05 sent        | [USDC transfer](https://unichain-sepolia.blockscout.com/tx/0x75d0b26732f5e4f9ddb640a7ee2169525ec95ea2ef1c6914b269af8e76d69a46) | [Lasna reaction](https://lasna.reactscan.net/tx/0xa166964d47ce14f07ee89b25788ce07e2d38e1dca4bf8457938e835686506964) | [Vault callback](https://unichain-sepolia.blockscout.com/tx/0xf521d0901b6c18bcc9f052f5d0f1e5dc7007b59b92bc68b19a9075d50dfdaab6) | [Open proof](https://rulebook-chi.vercel.app/runs/0xfa496fb75cc35521f8bdc9baf81a48ec3553d8a2c60202d889fea014d603f0de?network=testnet) |
| Unichain Sepolia   | Scheduled buy, 0.20 spent | [Lasna tick](https://lasna.reactscan.net/tx/0xd969804a28d0729b3516e1b6dfd05a9ca1704ab2dccc5c1258eaa1646256b3be)                | [Lasna reaction](https://lasna.reactscan.net/tx/0x9e73beaf15f223dc28c69012153a719a88e6927ebbc7038723402977a223f9a5) | [Vault callback](https://unichain-sepolia.blockscout.com/tx/0x5daade087d192861151065e47de8949cfdf8c7caa2e113c0b209737aa501dd61) | [Open proof](https://rulebook-chi.vercel.app/runs/0xfffe69f8cdaa1d23532aa4e11501b73f3a2092f25d62fdc0665477a9e04ba1af?network=testnet) |
| Base Sepolia       | 1.20 in, 0.20 sent        | [USDC transfer](https://base-sepolia.blockscout.com/tx/0x999e3d77a3f29bffbf82e467fd2b6878eb1d2e798c73f21faec03cf202b6590d)     | [Lasna reaction](https://lasna.reactscan.net/tx/0x9b5d8bf8f123e12451af1b13331d812a9888cd1ae50f43812a000c20cf6ada94) | [Vault callback](https://base-sepolia.blockscout.com/tx/0x28de738bf14c5a7b7b75787eb7dda7b445c94231379567d6cde3b4339577019e)     | [Open proof](https://rulebook-chi.vercel.app/runs/0xcc86135b1643f348db86320d7d10cc5c92f34e16fa8bc7b50f682fdbd558bb07?network=testnet) |
| Base Sepolia       | 0.60 in, 0.05 sent        | [USDC transfer](https://base-sepolia.blockscout.com/tx/0xfae706f05380beb2d83373338acd306034ad8919548b9999b9f824dd48a2c516)     | [Lasna reaction](https://lasna.reactscan.net/tx/0x2ad87442ff7710b450a9fc1c4aece3e1ed75ecfe84328c1df9b6372dfaec5f33) | [Vault callback](https://base-sepolia.blockscout.com/tx/0xe01a2cd900297c089b7ceece86c117a98de01083b5a1b3d40b022083a9485dad)     | [Open proof](https://rulebook-chi.vercel.app/runs/0xc19cb6b78609c87e0eb011589c0fd80fb9544d6fa7ca9cd524da924a8c644083?network=testnet) |
| Base Sepolia       | Scheduled buy, 0.20 spent | [Lasna tick](https://lasna.reactscan.net/tx/0x5b54f6f4496906e10ce397c713709d11d76860582d25526578b8ec981789c880)                | [Lasna reaction](https://lasna.reactscan.net/tx/0x176c1eb3026b464a6cbf2e66d18c7fe60db58792249603d8e58add100989055a) | [Vault callback](https://base-sepolia.blockscout.com/tx/0xdbd106931705b3bd602af3f450c48f8cc4d878f0c980a1358d373d9c0390119e)     | [Open proof](https://rulebook-chi.vercel.app/runs/0xc2bd27dd53053da6eb65c0379216aa06dc5c9e5332db294a73fc715a10c11477?network=testnet) |

## Queued testnet event that later settled

A 0.01 test USDC transfer on Base Sepolia triggered a workflow that settled on Unichain Sepolia. Lasna queued the event and later dispatched it under the same run ID. [Open the public recovery proof](https://rulebook-chi.vercel.app/runs/0x42295b622bd5a7dac7c51de388db134152f370472ec126293a6c41d3280033be?network=testnet)

Run ID `0x42295b622bd5a7dac7c51de388db134152f370472ec126293a6c41d3280033be`

| Step       | Network          | What the receipt proves                                                                                                                                   | Receipt                                                                                                                             |
| ---------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Transfer   | Base Sepolia     | USDC emitted a 0.01 test USDC `Transfer` to the watched wallet at log index 11.                                                                           | [Origin receipt](https://base-sepolia.blockscout.com/tx/0x4516ab2bda0e857560600f88c887dfb68c2dbd9af9cedbdb8f6ba9daf44d5b1f)         |
| Queue      | Reactive Lasna   | The Agent emitted `Queued` with the run ID and the observed 0.01 test USDC.                                                                               | [Queue receipt](https://lasna.reactscan.net/tx/0xb73b7dcb967335c56290a858fa2aeed85aa4aa8073743dcb48a049a50a948bb1)                  |
| Dispatch   | Reactive Lasna   | Seven Lasna blocks later, `Dispatched` linked the same run ID to the Base Sepolia transaction and log index and requested a callback on Unichain Sepolia. | [Dispatch receipt](https://lasna.reactscan.net/tx/0xe95c6c2ba40dae28a1387e0b8eb4f4367740e8e2add8145ed4812b687d2555cd)               |
| Settlement | Unichain Sepolia | The Vault recorded a confirmed `Outcome` for that run ID and a `Step` spending 0.01 test USDC.                                                            | [Settlement receipt](https://unichain-sepolia.blockscout.com/tx/0x1eac4e0b36f825b266879e7dc691d3082ce75920d128650cc178ed619f7638d1) |

The separate weekly-budget race test checks retry and replay protection. [Automated evidence](../README.md#recovery-case-weekly-budget-race)

## Trace a receipt through the code

Run `npm run verify:evidence` from the repository root to check all 23 documented runs against public RPCs. The command covers the nine dated Mainnet runs, the seven earlier Mainnet runs, the six Testnet smoke runs, and the queued Testnet recovery. [Dated evidence record](receipt-evidence.json) · [Receipt verifier](../scripts/verify-evidence.mjs)

1. **Origin.** In a payment receipt, find the USDC `Transfer` into the Vault. In a scheduled run, find the `Cron100` tick on Reactive Lasna or Reactive Mainnet.
2. **Reactive.** In the Reactive receipt, find `Dispatched` from the Agent proxy. Follow `react` into the delegated implementation. It matches the subscription and packs the origin chain, transaction, log index, and observation into a callback request. [Agent entry point](../contracts/src/workflow/v2/WorkflowAgentV2.sol) · [Reaction and dispatch](../contracts/src/workflow/v2/WorkflowAgentReactV2.sol)
3. **Settlement.** In the destination receipt, find `Outcome` from the Vault and the token transfers for a confirmed payment or swap. The Vault authenticates the callback proxy and its Agent, checks the authorized program and expiry, and evaluates the path using the dispatched observation. It enforces spending caps and the weekly budget. The run ID in `Outcome` matches the one in `Dispatched`. [Vault entry point](../contracts/src/workflow/v2/WorkflowVaultV2.sol) · [Path evaluation and settlement](../contracts/src/workflow/v2/WorkflowVaultSettlementV2.sol)

The proof page numbers paths from one. The stored path index in the smoke record starts at zero, so stored path 1 appears as **Path 2** in Rulebook.

## Verified automated evidence

See the verification table for the current Foundry, Vitest, and Playwright case counts. [Test suite totals](../README.md#verification)

- **Contracts** — Foundry covers authorization, triggers, settlement, and weekly budget enforcement. The repository also has a separate mainnet fork suite. The coverage gate measures shipped `src` contracts and enforces 80% line and 50% branch overall, with additional per-contract thresholds. [Coverage summary](../contracts/.coverage-summary.json)
- **Shared** — Vitest tests cover program encoding, validation, recipe generation, health derivation, and chain configuration.
- **Backend** — Vitest tests cover workflow indexing, activity, proof reads, health, marketplace, Rulewright, Bookkeeper assistant, Telegram linking, and release deployment validation.
- **Frontend** — Vitest and Playwright cover account onboarding, multichain setup, the builder, workflow archiving and restoration, execution activity, proof, Marketplace, Telegram notifications, Bookkeeper assistant, and offline recovery.
- **Deployments** — The deployment records hold factory addresses, start blocks, source commits, and bytecode hashes for both network environments. [Testnet factories](../deployments/workflows-v2.json) · [Mainnet factories](../deployments/workflows-v2-mainnet.json)

## Submission checklist

| Requirement                              | Result                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public source repository and MIT license | [Public GitHub repository](https://github.com/zaikaman/Rulebook) with the [MIT license](../LICENSE).                                                                                                                                                                                                                  |
| Active Workflow V2 factories             | [Mainnet addresses](../README.md#deployed-contracts) and [testnet records](../deployments/workflows-v2.json).                                                                                                                                                                                                         |
| Origin → Reactive → callback             | [Three scheduled buys](#scheduled-buys-from-one-mainnet-authorization), [six scripted sweeps](#scripted-mainnet-income-sweeps), [seven earlier mainnet trails](#mainnet-income-sweep), [six testnet smoke trails](#complete-transaction-trails), and [one queued recovery](#queued-testnet-event-that-later-settled). |
| Hosted app                               | [rulebook-chi.vercel.app](https://rulebook-chi.vercel.app).                                                                                                                                                                                                                                                           |
| Demo video under three minutes           | [2:48 demo on YouTube](https://www.youtube.com/watch?v=nt2Qpk1_H1Q) and [written walkthrough](demo/README.md).                                                                                                                                                                                                        |

- [Hosted app](https://rulebook-chi.vercel.app)
- [Public repository](https://github.com/zaikaman/Rulebook)
- [Active Workflow V2 factories](../deployments/workflows-v2.json)
