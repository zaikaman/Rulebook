import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { Client } from 'pg';
import { setTimeout as delay } from 'node:timers/promises';

import { privateKeyToAccount } from 'viem/accounts';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  decodeFunctionData,
  encodeFunctionData,
  erc20Abi,
  formatEther,
  getAbiItem,
  http,
  isAddressEqual,
  keccak256,
  parseAbi,
  parseEventLogs,
  parseEther,
  parseUnits,
  toFunctionSelector,
  zeroAddress,
  zeroHash,
} from 'viem';
import {
  createWorkflowV2Recipe,
  decodeWorkflowV2,
  encodeWorkflowV2,
  executionCreditAbi,
  getChain,
  workflowAgentFactoryV2Abi,
  workflowAgentV2Abi,
  workflowVaultFactoryV2Abi,
  workflowVaultV2Abi,
  workflowV2Trigger,
} from '@rulebook/shared';

const db = new Client({
  connectionString: process.env.DATABASE_URL ?? process.env.SUPABASE_DB_URL,
  connectionTimeoutMillis: 7000,
  query_timeout: 10000,
});
db.on('error', () => {
  process.exitCode = 1;
});
await db.connect();
const jobId = process.env.MAINNET_EVIDENCE_JOB_ID;
assert.ok(jobId);
try {
  const deploy = JSON.parse(
    fs.readFileSync(
      new URL('../../deployments/workflows-v2-mainnet.json', import.meta.url),
      'utf8',
    ),
  );
  const ownerKey = '0x' + process.env.MAINNET_EVIDENCE_OWNER_KEY.trim().replace(/^0x/i, '');
  const owner = privateKeyToAccount(ownerKey);
  const backup = JSON.parse(process.env.MAINNET_EVIDENCE_PAYER_ENCRYPTED);
  const decipher = createDecipheriv(
    'aes-256-gcm',
    scryptSync(Buffer.from(ownerKey.slice(2), 'hex'), Buffer.from(backup.salt, 'hex'), 32),
    Buffer.from(backup.iv, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(backup.tag, 'hex'));
  const payer = privateKeyToAccount(
    Buffer.concat([
      decipher.update(Buffer.from(backup.ciphertext, 'hex')),
      decipher.final(),
    ]).toString('utf8'),
  );
  assert.ok(!isAddressEqual(owner.address, payer.address));
  const same = (a, b) => a && b && isAddressEqual(a, b);
  function network(id, url, symbol) {
    const chain = defineChain({
      id,
      name: getChain(id).name,
      nativeCurrency: { name: symbol, symbol, decimals: 18 },
      rpcUrls: { default: { http: [url] } },
    });
    const transport = http(url, { timeout: 12000, retryCount: 1 });
    const wallet = (account) =>
      createWalletClient({
        account,
        chain,
        transport: http(url, { timeout: 12000, retryCount: 0 }),
      });
    return { id, read: createPublicClient({ chain, transport }), wallet };
  }
  const uni = network(130, 'https://mainnet.unichain.org', 'ETH');
  const react = network(1597, 'https://mainnet-rpc.rnk.dev/', 'REACT');
  const { usdc, callbackProxy } = getChain(130);
  const { systemContract } = getChain(1597);
  const read = (net, address, abi, functionName, args = []) =>
    net.read.readContract({ address, abi, functionName, args });
  const token = (address) => read(uni, usdc, erc20Abi, 'balanceOf', [address]);
  const credit = (net, contract, target, name = 'reserves') =>
    read(net, contract, executionCreditAbi, name, [target]);
  const balance = (net, address) => net.read.getBalance({ address });
  const agent = await read(
    react,
    deploy.find((x) => x.chainId === 1597).address,
    workflowAgentFactoryV2Abi,
    'agentOf',
    [owner.address],
  );
  const vault = await read(
    uni,
    deploy.find((x) => x.chainId === 130).address,
    workflowVaultFactoryV2Abi,
    'vaultOf',
    [owner.address],
  );
  assert.ok(agent !== zeroAddress && vault !== zeroAddress);
  assert.ok(same(await read(react, agent, workflowAgentV2Abi, 'vaults', [130]), vault));
  assert.ok(same(await read(uni, vault, workflowVaultV2Abi, 'agent'), agent));
  assert.equal(await uni.read.getChainId(), 130);
  assert.equal(await react.read.getChainId(), 1597);

  const plan = JSON.parse(process.env.MAINNET_EVIDENCE_PLAN);
  assert.equal(plan.length, 6);
  assert.equal(new Set(plan.map((item) => item.utc)).size, 3);
  assert.equal(plan.filter((item) => item.weeklyCap).length, 1);
  for (const item of plan) {
    assert.ok(same(item.recipient, owner.address) || same(item.recipient, payer.address));
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(item.utc));
  }
  const units = (x) => parseUnits(x, 6);
  const amounts = (value) => {
    assert.ok(typeof value === 'string' && /^\d+(\.\d{1,6})?$/.test(value));
    const amount = units(value);
    assert.ok(amount > 0n);
    return amount;
  };
  const dates = [...new Set(plan.map((item) => item.utc))].sort();
  for (const [index, item] of plan.entries()) {
    const payment = amounts(item.payment);
    const payout = amounts(item.payout);
    assert.equal(item.utc, dates[Math.floor(index / 2)]);
    assert.ok(payout <= payment);
    if (item.weeklyCap) assert.ok(amounts(item.weeklyCap) < payout);
  }
  const concurrent = process.env.MAINNET_EVIDENCE_CONCURRENT_BUY
    ? JSON.parse(process.env.MAINNET_EVIDENCE_CONCURRENT_BUY)
    : null;
  if (concurrent) {
    assert.match(concurrent.workflow, /^0x[0-9a-f]{64}$/);
    assert.match(concurrent.programHash, /^0x[0-9a-f]{64}$/);
    assert.match(concurrent.epoch, /^[1-9][0-9]*$/);
    amounts(concurrent.reservedUsd);
  }
  const concurrentReserve = concurrent ? Number(concurrent.reservedUsd) : 0;
  const now = () => new Date().toISOString();
  const today = now().slice(0, 10);
  const firstClaim = await db.query(
    `update public.mainnet_evidence_batches set state = 'running', updated_at = now()
   where id = $1 and state = 'ready' and next_day = (now() at time zone 'utc')::date and next_day = $2
   returning journal`,
    [jobId, today],
  );
  const journal = firstClaim.rows[0]?.journal;
  if (journal) await execute(journal);

  async function execute(journal) {
    const starting = {
      callback: BigInt(journal.initialCredit.callback),
      watching: BigInt(journal.initialCredit.watching),
    };
    const prior = journal.runs.length;
    const topups = JSON.parse(process.env.MAINNET_EVIDENCE_CREDIT_TOPUPS ?? '[]');
    const verifyTopups = async () => {
      const used = new Set();
      for (const { chainId, hash } of topups) {
        assert.match(hash, /^0x[0-9a-f]{64}$/);
        assert.ok(!used.has(hash), 'Duplicate execution-credit top-up');
        used.add(hash);
        assert.ok(chainId === uni.id || chainId === react.id);
        const [net, provider, account, key] =
          chainId === uni.id
            ? [uni, callbackProxy, vault, 'callback']
            : [react, systemContract, agent, 'watching'];
        const [tx, receipt] = await Promise.all([
          net.read.getTransaction({ hash }),
          net.read.getTransactionReceipt({ hash }),
        ]);
        const call = decodeFunctionData({ abi: executionCreditAbi, data: tx.input });
        assert.ok(
          receipt.status === 'success' &&
            same(tx.to, provider) &&
            call.functionName === 'depositTo' &&
            same(call.args[0], account) &&
            tx.value > 0n,
          'Invalid execution-credit top-up',
        );
        starting[key] += tx.value;
      }
      journal.creditTopups = topups;
    };
    const save = async (state = 'running', next = null) => {
      const value = JSON.stringify(journal, (_, x) => (typeof x === 'bigint' ? String(x) : x));
      const result = await db.query(
        `update public.mainnet_evidence_batches set state = $2, journal = $3::jsonb, next_day = $4, updated_at = now()
       where id = $1 and state = 'running'`,
        [jobId, state, value, next],
      );
      assert.equal(result.rowCount, 1, 'Proof run lost its claim');
    };

    async function prices() {
      const keys = ['coingecko:ethereum', 'coingecko:reactive-network', 'coingecko:usd-coin'];
      const res = await fetch('https://coins.llama.fi/prices/current/' + keys.join(','), {
        signal: AbortSignal.timeout(8000),
      });
      assert.ok(res.ok, 'Price service unavailable');
      const data = await res.json();
      return keys.map((key) => {
        const q = data.coins[key];
        assert.ok(
          q &&
            q.confidence >= 0.9 &&
            Math.abs(Date.now() / 1000 - q.timestamp) < 3600 &&
            q.price > 0,
          'Missing or stale price for ' + key,
        );
        return q.price;
      });
    }
    const gas = {
      payerFunding: 120_000n,
      authorize: 1_800_000n,
      enable: 2_800_000n,
      origin: 120_000n,
      revoke: 125_000n,
      disable: 325_000n,
    };
    const asNative = (n) => Number(formatEther(n));
    const maxL1 = parseAbi(['function getL1FeeUpperBound(uint256) view returns (uint256)']);
    const uniGasSum = gas.payerFunding + gas.authorize + gas.origin + gas.revoke;
    const reactGasSum = gas.enable + gas.disable;
    const weeklyReason = toFunctionSelector('WeeklyBudgetExceeded()');
    const events = {
      dispatch: getAbiItem({ abi: workflowAgentV2Abi, name: 'Dispatched' }),
      outcome: getAbiItem({ abi: workflowVaultV2Abi, name: 'Outcome' }),
    };

    async function budget(run, item) {
      const [ethUsd, reactUsd, usdcUsd] = await prices();
      const [
        uniQuote,
        reactQuote,
        l1,
        ownerEth,
        ownerReact,
        payerEth,
        ownerUsdc,
        payerUsdc,
        callbackFunds,
        watchFunds,
      ] = await Promise.all([
        uni.read.getGasPrice(),
        react.read.getGasPrice(),
        read(uni, '0x420000000000000000000000000000000000000F', maxL1, 'getL1FeeUpperBound', [
          10_000n,
        ]),
        balance(uni, owner.address),
        balance(react, owner.address),
        balance(uni, payer.address),
        token(owner.address),
        token(payer.address),
        credit(uni, callbackProxy, vault),
        credit(react, systemContract, agent),
      ]);
      const price = { uni: uniQuote * 2n, react: reactQuote + 5_000_000_000n };
      const uniMax = uniGasSum * price.uni + 4n * l1;
      const reactMax = reactGasSum * price.react;
      assert.ok(
        callbackFunds <= starting.callback && watchFunds <= starting.watching,
        'Unreconciled execution-credit increase',
      );
      // Include observed callback charges and a conservative allowance for the two scripted
      // callbacks and up to two remaining buys. Prepaid monitoring is bounded by its full reserve.
      const futureCallbacks = 4n;
      const callbackAllowance = futureCallbacks * (1_500_000n * price.uni + l1);
      const reservesMax =
        asNative(starting.callback - callbackFunds + callbackAllowance) * ethUsd +
        asNative(starting.watching) * reactUsd;
      const feeMaximum = (asNative(uniMax) * ethUsd + asNative(reactMax) * reactUsd) * 2;
      const costMaximum = (planned) =>
        feeMaximum + Number(planned.payment) * Math.max(1, usdcUsd) * 1.02;
      const maximum = costMaximum(item);
      const scheduledMaximum = concurrent
        ? plan.slice(run.number - 1).reduce((sum, planned) => sum + costMaximum(planned), 0)
        : maximum;
      const priorMaximum = journal.runs.reduce((sum, past) => {
        if (!past.transactions.origin?.paid) return sum;
        const fees = Object.values(past.transactions).reduce(
          (fee, attempt) =>
            fee +
            (attempt.feeWei === undefined
              ? 0
              : asNative(BigInt(attempt.feeWei)) *
                (attempt.chainId === uni.id ? ethUsd : reactUsd)),
          0,
        );
        return sum + Number(past.payment) * Math.max(1, usdcUsd) * 1.02 + 2 * fees;
      }, 0);
      assert.ok(
        uniQuote > 0n && reactQuote > 0n && price.react * gas.enable < parseEther('0.99'),
        'Unexpected gas quote',
      );
      assert.ok(
        ownerEth >= uniMax && payerEth >= gas.origin * price.uni + l1 && ownerReact >= reactMax,
        'Missing native gas on a signing wallet',
      );
      assert.ok(ownerUsdc + payerUsdc >= units(item.payment), 'Missing USDC');
      assert.ok(
        callbackFunds >= parseEther('0.0000025') && watchFunds >= parseEther('0.08'),
        'Insufficient existing Reactive reserves',
      );
      for (const [net, provider, account] of [
        [uni, callbackProxy, vault],
        [react, systemContract, agent],
      ]) {
        assert.equal(await credit(net, provider, account, 'debt'), 0n, 'Existing fee debt');
        assert.equal(await balance(net, account), 0n, 'Unexpected direct native contract balance');
      }
      assert.equal(
        await read(uni, vault, workflowVaultV2Abi, 'paymentWorkflow'),
        zeroHash,
        'Another payment workflow is authorized',
      );
      const ids = await read(react, agent, workflowAgentV2Abi, 'workflowIds');
      for (const id of ids) {
        const entry = await read(react, agent, workflowAgentV2Abi, 'entries', [id]);
        if (Number(entry[4]) === 0) continue;
        assert.ok(
          concurrent &&
            id === concurrent.workflow &&
            entry[0] === concurrent.programHash &&
            entry[1] === BigInt(concurrent.epoch) &&
            Number(entry[4]) === workflowV2Trigger.schedule &&
            Number(entry[5]) === uni.id,
          'Unexpected active Agent workflow',
        );
        const auth = await read(uni, vault, workflowVaultV2Abi, 'authorizations', [id]);
        assert.ok(auth[0] === entry[0] && auth[1] === entry[1] && auth[3]);
        const program = decodeWorkflowV2(
          await read(react, agent, workflowAgentV2Abi, 'programs', [entry[0]]),
        );
        const activation = await uni.read.getBlock({ blockNumber: auth[2] });
        assert.ok(program.interval > 0 && program.expires > activation.timestamp);
        const maximumRuns =
          1n + (program.expires - activation.timestamp) / BigInt(program.interval);
        const principalMaximum =
          (Number(maximumRuns * program.usdcCap) / 1_000_000) * Math.max(1, usdcUsd) * 1.02;
        assert.ok(
          principalMaximum <= concurrentReserve,
          'Concurrent workflow principal exceeds its reserved budget',
        );
      }
      run.estimate = {
        utc: now(),
        ethUsd,
        reactUsd,
        usdcUsd,
        maximum,
        cumulativeMaximum: priorMaximum + scheduledMaximum + reservesMax + concurrentReserve,
      };
      journal.lastBudgetCeilingUsd = null;
      await save();
      return { price, payerUsdc };
    }

    async function tx(
      run,
      label,
      net,
      to,
      abi,
      functionName,
      args,
      gasLimit,
      gasPrice,
      signer = owner,
    ) {
      const call = { address: to, abi, functionName, args, account: signer };
      await net.read.simulateContract(call);
      assert.ok(
        (await net.read.estimateContractGas(call)) <= gasLimit,
        label + ' estimated gas exceeds the signed limit',
      );
      const nonce = await net.read.getTransactionCount({
        address: signer.address,
        blockTag: 'latest',
      });
      const wallet = net.wallet(signer);
      const serializedTransaction = await wallet.signTransaction({
        to,
        data: encodeFunctionData(call),
        nonce,
        gas: gasLimit,
        gasPrice,
        type: 'legacy',
      });
      const hash = keccak256(serializedTransaction);
      // Record the hash before broadcast so an interrupted send can be reconciled by RPC.
      const attempt = (run.transactions[label] = {
        chainId: net.id,
        sender: signer.address,
        nonce,
        gasLimit,
        gasPrice,
        hash,
      });
      await save();
      assert.equal(await wallet.sendRawTransaction({ serializedTransaction }), hash);
      const receipt = await net.read.waitForTransactionReceipt({
        hash,
        confirmations: 2,
        timeout: 80000,
      });
      attempt.paid = receipt.status === 'success';
      const raw = await net.read.request({ method: 'eth_getTransactionReceipt', params: [hash] });
      attempt.block = receipt.blockNumber;
      attempt.feeWei =
        receipt.gasUsed * (raw.effectiveGasPrice ? BigInt(raw.effectiveGasPrice) : gasPrice) +
        BigInt(raw.l1Fee ?? 0);
      await save();
      assert.equal(receipt.status, 'success', label + ' reverted');
      return receipt;
    }

    async function event(net, address, abiEvent, args, start, predicate) {
      let from = start;
      for (let i = 0; i < 65; i++) {
        const head = await net.read.getBlockNumber({ cacheTime: 0 });
        while (from <= head) {
          const end = from + 99n < head ? from + 99n : head;
          const logs = await net.read.getLogs({
            address,
            event: abiEvent,
            args,
            fromBlock: from,
            toBlock: end,
            strict: true,
          });
          const match = logs.find(predicate);
          if (match) return match;
          from = end + 1n;
        }
        await delay(2500);
      }
      throw Error('Timed out observing ' + abiEvent.name);
    }

    function transfers(receipt) {
      return parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: receipt.logs }).filter(
        (l) => same(l.address, usdc),
      );
    }
    async function verifyRun(run) {
      const [origin, decision, callback] = await Promise.all([
        uni.read.getTransactionReceipt({ hash: run.transactions.origin.hash }),
        react.read.getTransactionReceipt({ hash: run.dispatch }),
        uni.read.getTransactionReceipt({ hash: run.callback }),
      ]);
      for (const r of [origin, decision, callback]) assert.equal(r.status, 'success');
      const payment = transfers(origin).find(
        (l) => same(l.args.from, payer.address) && same(l.args.to, vault),
      );
      assert.equal(payment?.args.value, units(run.payment));
      const dispatched = parseEventLogs({
        abi: workflowAgentV2Abi,
        eventName: 'Dispatched',
        logs: decision.logs,
      }).find(
        (l) =>
          same(l.address, agent) &&
          l.args.workflow === run.workflow &&
          l.args.originTransaction === origin.transactionHash &&
          l.args.originLogIndex === BigInt(payment.logIndex),
      );
      assert.ok(
        dispatched &&
          dispatched.args.runId === run.runId &&
          Number(dispatched.args.originChain) === uni.id &&
          Number(dispatched.args.chain) === uni.id,
      );
      assert.ok(same(callback.to, callbackProxy));
      const outcome = parseEventLogs({
        abi: workflowVaultV2Abi,
        eventName: 'Outcome',
        logs: callback.logs,
      }).find(
        (l) =>
          same(l.address, vault) && l.args.runId === run.runId && l.args.workflow === run.workflow,
      );
      assert.ok(outcome);
      const payout = transfers(callback).filter((l) => same(l.args.from, vault));
      if (run.weeklyCap) {
        assert.equal(Number(outcome.args.status), 2);
        assert.equal(outcome.args.reason, weeklyReason);
        assert.equal(payout.length, 0);
      } else {
        assert.equal(Number(outcome.args.status), 1);
        assert.equal(payout.length, 1);
        assert.ok(same(payout[0].args.to, run.recipient));
        assert.equal(payout[0].args.value, units(run.payout));
      }
      const block = await uni.read.getBlock({ blockNumber: origin.blockNumber });
      run.originUtc = new Date(Number(block.timestamp) * 1000).toISOString();
      assert.equal(
        run.originUtc.slice(0, 10),
        run.utc,
        'Origin did not land on the scheduled UTC day',
      );
      run.outcome = run.weeklyCap ? 'SKIPPED (weekly cap)' : 'CONFIRMED';
    }

    function safeError(err) {
      return String(err.shortMessage ?? err.message)
        .replace(/0x[0-9a-f]{64}/gi, '[redacted]')
        .slice(0, 350);
    }
    async function runOne(item, index) {
      const run = { ...item, number: index + 1, transactions: {}, status: 'preflight' };
      journal.runs.push(run);
      await save();
      const { price, payerUsdc } = await budget(run, item);
      const epoch = 1n;
      const title = 'Dated mainnet sweep ' + run.number;
      const workflow = (run.workflow = keccak256(randomBytes(32)));
      const recipe = createWorkflowV2Recipe(
        'income-sweep',
        {
          minimumPaymentUsdc: item.payment,
          sendUsdc: item.payout,
          recipient: item.recipient,
        },
        { chain: uni.id, originChain: uni.id },
      );
      const block = await uni.read.getBlock();
      const encoded = encodeWorkflowV2({ ...recipe, expires: block.timestamp + 900n });
      const hash = keccak256(encoded);
      const normal = [workflow, epoch, encoded, title];
      const authorization = item.weeklyCap ? 'authorizeWithWeeklyBudget' : 'authorize';
      const args = item.weeklyCap ? [...normal, units(item.weeklyCap), 0n] : normal;
      const estimate = await uni.read.estimateContractGas({
        address: vault,
        abi: workflowVaultV2Abi,
        functionName: authorization,
        args,
        account: owner,
      });
      assert.ok(
        estimate <= gas.authorize,
        'Vault authorization estimate is above the signed limit',
      );

      try {
        const gap = units(item.payment) - payerUsdc;
        if (gap > 0n)
          await tx(
            run,
            'payerFunding',
            uni,
            usdc,
            erc20Abi,
            'transfer',
            [payer.address, gap],
            gas.payerFunding,
            price.uni,
          );
        await tx(
          run,
          'authorize',
          uni,
          vault,
          workflowVaultV2Abi,
          authorization,
          args,
          gas.authorize,
          price.uni,
        );
        const auth = await read(uni, vault, workflowVaultV2Abi, 'authorizations', [workflow]);
        assert.ok(hash === auth[0] && auth[1] === epoch && auth[3]);
        const enabled = await tx(
          run,
          'enable',
          react,
          agent,
          workflowAgentV2Abi,
          'enable',
          [...normal, auth[2]],
          gas.enable,
          price.react,
        );
        const entry = await read(react, agent, workflowAgentV2Abi, 'entries', [workflow]);
        assert.ok(
          entry[0] === hash && Number(entry[4]) !== 0 && Number(entry[5]) === uni.id,
          'Payment subscription was not armed',
        );
        await delay(6000);
        const origin = await tx(
          run,
          'origin',
          uni,
          usdc,
          erc20Abi,
          'transfer',
          [vault, units(item.payment)],
          gas.origin,
          price.uni,
          payer,
        );
        const payment = transfers(origin).find(
          (l) => same(l.args.from, payer.address) && same(l.args.to, vault),
        );
        assert.equal(payment?.args.value, units(item.payment));
        const dispatch = await event(
          react,
          agent,
          events.dispatch,
          { workflow },
          enabled.blockNumber,
          (l) =>
            l.args.originTransaction === origin.transactionHash &&
            l.args.originLogIndex === BigInt(payment.logIndex),
        );
        run.dispatch = dispatch.transactionHash;
        run.runId = dispatch.args.runId;
        await save();
        const settled = await event(
          uni,
          vault,
          events.outcome,
          { runId: run.runId },
          origin.blockNumber,
          (l) => l.args.workflow === workflow,
        );
        run.callback = settled.transactionHash;
        await save();
        await uni.read.waitForTransactionReceipt({
          hash: run.callback,
          confirmations: 2,
          timeout: 80000,
        });
        await verifyRun(run);
        run.status = 'verified';
      } catch (err) {
        run.status = 'failed';
        run.error = safeError(err);
        throw err;
      } finally {
        await save();
        const failures = [];
        for (const [label, net, address, abi, state, apply] of [
          [
            'revoke',
            uni,
            vault,
            workflowVaultV2Abi,
            'authorizations',
            (state) => state[1] === epoch && state[3],
          ],
          [
            'disable',
            react,
            agent,
            workflowAgentV2Abi,
            'entries',
            (state) => state[1] === epoch && Number(state[4]) !== 0,
          ],
        ]) {
          try {
            const stateValue = await read(net, address, abi, state, [workflow]);
            if (apply(stateValue))
              await tx(
                run,
                label,
                net,
                address,
                abi,
                label,
                [workflow, epoch],
                gas[label],
                net === uni ? price.uni : price.react,
              );
          } catch (err) {
            failures.push(label + ': ' + safeError(err));
          }
        }
        if (failures.length) {
          run.cleanupErrors = failures;
          await save();
        }
      }
      if (run.cleanupErrors?.length) throw Error(run.cleanupErrors.join(', '));
    }
    async function tally() {
      const [ethUsd, reactUsd, usdcUsd] = await prices();
      const [remainingCallback, remainingWatching] = await Promise.all([
        credit(uni, callbackProxy, vault),
        credit(react, systemContract, agent),
      ]);
      const [callbackDebt, watchDebt] = await Promise.all([
        credit(uni, callbackProxy, vault, 'debt'),
        credit(react, systemContract, agent, 'debt'),
      ]);
      assert.equal(callbackDebt + watchDebt, 0n, 'Reactive fee debt must be reconciled');
      const signed = { [uni.id]: 0n, [react.id]: 0n };
      let grossUsdc = 0;
      for (const run of journal.runs) {
        if (run.transactions.origin?.paid) grossUsdc += Number(run.payment);
        for (const attempt of Object.values(run.transactions)) {
          if (attempt.feeWei !== undefined) signed[attempt.chainId] += BigInt(attempt.feeWei);
        }
      }
      assert.ok(
        remainingCallback <= starting.callback && remainingWatching <= starting.watching,
        'Credit changed externally',
      );
      const callback = starting.callback - remainingCallback;
      const watching = starting.watching - remainingWatching;
      const totalUsd =
        grossUsdc * usdcUsd +
        asNative(signed[uni.id] + callback) * ethUsd +
        asNative(signed[react.id] + watching) * reactUsd;
      return {
        totalUsd,
        grossUsdc,
        totalReact: formatEther(signed[react.id] + watching),
        walletReact: formatEther(signed[react.id]),
        monitoringReact: formatEther(watching),
        walletEth: formatEther(signed[uni.id]),
        callbackEth: formatEther(callback),
        ethUsd,
        reactUsd,
        usdcUsd,
        valuedUtc: now(),
      };
    }
    try {
      await verifyTopups();
      journal.status = 'running';
      journal.nextUtc = null;
      assert.ok([2, 4].includes(prior), 'Unexpected proof checkpoint');
      assert.ok(
        same(journal.owner, owner.address) &&
          same(journal.payer, payer.address) &&
          same(journal.vault, vault) &&
          same(journal.agent, agent),
      );
      for (const previous of journal.runs) {
        assert.equal(previous.status, 'verified');
        assert.ok(
          previous.transactions.revoke?.paid &&
            previous.transactions.disable?.paid &&
            !previous.cleanupErrors,
        );
        await verifyRun(previous);
      }
      const batch = plan.slice(prior, prior + 2);
      assert.ok(
        batch.every((item) => item.utc === today),
        'Unexpected proof date',
      );
      for (const [offset, item] of batch.entries()) {
        assert.equal(now().slice(0, 10), today);
        await runOne(item, prior + offset);
      }

      await delay(15000);
      journal.costs = await tally();
      journal.concurrentBuyReserveUsd = concurrentReserve;
      if (journal.runs.length === plan.length) {
        for (const run of journal.runs) await verifyRun(run);
        assert.equal(new Set(journal.runs.map((run) => run.originUtc.slice(0, 10))).size, 3);
        assert.equal(journal.runs.filter((run) => run.outcome === 'CONFIRMED').length, 5);
        assert.equal(
          journal.runs.filter((run) => run.outcome === 'SKIPPED (weekly cap)').length,
          1,
        );
        journal.status = 'complete';
        journal.finishedUtc = now();
        await save('complete');
      } else {
        const next = plan[journal.runs.length].utc;
        journal.status = 'waiting';
        journal.nextUtc = next + 'T09:05:00Z';
        await save('ready', next);
      }
    } catch (err) {
      const run = journal.runs.at(-1);
      if (run?.number > prior && run.status !== 'verified') {
        run.status = 'failed';
        run.error ??= safeError(err);
      }
      journal.status = 'stopped';
      journal.error = safeError(err);
      try {
        journal.costs = await tally();
      } catch (tallyError) {
        journal.costError = safeError(tallyError);
      }
      await save('stopped');
      process.exitCode = 1;
    }
  }
} finally {
  await db.end();
}
