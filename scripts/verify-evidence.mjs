#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  automationChainFor,
  fundsChainsFor,
  getChain,
  workflowAgentV2Abi,
  workflowV2Action,
  workflowV2RecentRunsResponseSchema,
  workflowVaultV2Abi,
} from '@rulebook/shared';
import {
  createPublicClient,
  erc20Abi,
  http,
  isAddressEqual,
  parseEventLogs,
  toEventSelector,
  toFunctionSelector,
} from 'viem';

const readRecord = async (name) =>
  JSON.parse(await readFile(new URL(`../deployments/${name}.json`, import.meta.url), 'utf8'));
const [mainnet, testnet, published, dated] = await Promise.all([
  readRecord('workflows-v2-mainnet-smoke'),
  readRecord('workflows-v2-smoke'),
  readRecord('workflows-v2-mainnet-proofs'),
  readFile(new URL('../docs/receipt-evidence.json', import.meta.url), 'utf8').then(JSON.parse),
]);
const { runs: publishedRuns } = workflowV2RecentRunsResponseSchema.parse(published);
const publishedById = new Map(publishedRuns.map((run) => [run.id, run]));
assert.equal(publishedById.size, publishedRuns.length, 'Duplicate published run');
assert.ok(isAddressEqual(published.factory, mainnet.agentFactory));

const clients = new Map();
const receipts = new Map();
const rows = [];
// Reactive Mainnet and Lasna emit cron logs from the predeploy in ChainConfig.sol.
const cronEmitter = '0x0000000000000000000000000000000000ffffff';
const cron100 = toEventSelector('Cron100(uint256)');
const weeklyBudgetExceeded = toFunctionSelector('WeeklyBudgetExceeded()');

async function checkReceipt(chain, label, transaction, check) {
  const row = { Chain: getChain(chain).name, Receipt: label, Transaction: transaction };
  try {
    assert.match(transaction, /^0x[0-9a-f]{64}$/i, 'Invalid transaction hash');
    const key = `${chain}:${transaction.toLowerCase()}`;
    if (!receipts.has(key)) {
      receipts.set(key, clients.get(chain).getTransactionReceipt({ hash: transaction }));
    }
    const receipt = await receipts.get(key);
    assert.equal(
      receipt.transactionHash.toLowerCase(),
      transaction.toLowerCase(),
      'Wrong receipt hash',
    );
    assert.equal(receipt.status, 'success', 'Receipt did not succeed');
    const result = await check?.(receipt.logs, receipt);
    rows.push({ ...row, Result: 'PASS' });
    return result;
  } catch (error) {
    console.error(
      `${row.Chain} / ${label} / ${transaction}: ${error.shortMessage ?? error.message}`,
    );
    rows.push({ ...row, Result: 'FAIL' });
    return undefined;
  }
}

async function checkCleanup(chain, automation, label, cleanup) {
  if (cleanup.vaultRevokeTransaction) {
    await checkReceipt(chain, `${label} revoke`, cleanup.vaultRevokeTransaction);
  }
  if (cleanup.agentDisableTransaction) {
    await checkReceipt(automation, `${label} disable`, cleanup.agentDisableTransaction);
  }
}

function tokenTransfers(logs, token) {
  return parseEventLogs({
    abi: erc20Abi,
    eventName: 'Transfer',
    logs: logs.filter(({ address }) => isAddressEqual(address, token)),
  });
}

async function checkRun(evidence, { chainId, vault }, recipe, run, label, proof) {
  const automation = evidence.automationChainId;
  const sweep = run.inputUsdcBaseUnits !== undefined;
  const originChain = run.originChain ?? (sweep ? chainId : automation);
  const id = run.runId;
  const { usdc, weth } = getChain(chainId);
  const spent = BigInt(run.spentUsdcBaseUnits);
  assert.ok(run.status === 'confirmed' || (sweep && run.status === 'skipped'));
  const skipped = run.status === 'skipped';

  async function checkTimestamp(chain, receipt) {
    const block = await clients.get(chain).getBlock({ blockHash: receipt.blockHash });
    assert.equal(new Date(Number(block.timestamp) * 1000).toISOString(), run.utc);
  }

  const dispatch = await checkReceipt(
    automation,
    `${label} Dispatch`,
    run.lasnaTransaction,
    (logs, receipt) => {
      const events = parseEventLogs({ abi: workflowAgentV2Abi, eventName: 'Dispatched', logs });
      const match = events.find(
        ({ address, args }) =>
          isAddressEqual(address, evidence.agent) &&
          args.runId === id &&
          args.chain === chainId &&
          args.programHash === recipe.programHash &&
          (!recipe.workflow || args.workflow === recipe.workflow) &&
          args.originChain === originChain &&
          args.originTransaction === run.originTransaction,
      );
      assert.ok(match, 'Missing matching Agent Dispatched event');
      if (run.epoch !== undefined) assert.equal(match.args.epoch, BigInt(run.epoch));
      if (run.originLogIndex !== undefined) {
        assert.equal(match.args.originLogIndex, BigInt(run.originLogIndex));
      }
      if (proof) {
        assert.equal(
          proof.originLogIndex,
          match.args.originLogIndex.toString(),
          'Wrong published origin log index',
        );
        assert.equal(proof.expiresAt, Number(match.args.expiresAt), 'Wrong published expiry');
      }
      return { ...match.args, blockNumber: receipt.blockNumber };
    },
  );

  const input = await checkReceipt(
    originChain,
    `${label} origin`,
    run.originTransaction,
    async (logs, receipt) => {
      assert.ok(dispatch, 'Cannot verify the origin log without a matching dispatch');
      if (!sweep) {
        const tick = logs.find(({ logIndex }) => BigInt(logIndex) === dispatch.originLogIndex);
        assert.ok(
          tick?.topics[0] === cron100 && isAddressEqual(tick.address, cronEmitter),
          'Dispatched origin log is not a Cron100 tick from the Reactive cron predeploy',
        );
        return undefined;
      }
      if (run.utc) await checkTimestamp(originChain, receipt);
      const transfer = tokenTransfers(logs, getChain(originChain).usdc).find(
        ({ logIndex }) => BigInt(logIndex) === dispatch.originLogIndex,
      );
      assert.ok(transfer, 'Dispatched origin log is not a USDC Transfer');
      assert.ok(
        isAddressEqual(transfer.args.to, run.watched ?? vault),
        'Origin transfer did not reach the expected Vault or watched address',
      );
      assert.equal(transfer.args.value, BigInt(run.inputUsdcBaseUnits), 'Wrong input amount');
      if (run.payer) assert.ok(isAddressEqual(transfer.args.from, run.payer), 'Wrong payer');
      return transfer.args;
    },
  );

  if (run.queueTransaction) {
    await checkReceipt(automation, `${label} queue`, run.queueTransaction, (logs, receipt) => {
      assert.ok(dispatch && input, 'Cannot verify queue without the origin and dispatch');
      const queued = parseEventLogs({ abi: workflowAgentV2Abi, eventName: 'Queued', logs }).find(
        ({ address, args }) =>
          isAddressEqual(address, evidence.agent) &&
          args.workflow === dispatch.workflow &&
          args.runId === id,
      );
      assert.ok(queued, 'Missing matching Agent Queued event');
      assert.equal(queued.args.observed, input.value, 'Queued amount differs from the origin');
      assert.ok(isAddressEqual(queued.args.actor, input.to), 'Wrong watched actor in queue');
      assert.equal(dispatch.blockNumber - receipt.blockNumber, 7n, 'Wrong queue-to-dispatch delay');
    });
  }

  await checkReceipt(
    chainId,
    `${label} settlement`,
    run.destinationTransaction,
    async (logs, receipt) => {
      assert.ok(dispatch, 'Cannot verify settlement without a matching dispatch');
      if (!sweep && run.utc) await checkTimestamp(chainId, receipt);
      assert.ok(
        receipt.to && isAddressEqual(receipt.to, getChain(chainId).callbackProxy),
        'Settlement did not use the network callback proxy',
      );
      const events = parseEventLogs({
        abi: workflowVaultV2Abi,
        eventName: ['Outcome', 'Step', 'Observation'],
        logs: logs.filter(({ address }) => isAddressEqual(address, vault)),
      }).filter(({ args }) => args.runId === id);
      const outcome = events.find(({ eventName }) => eventName === 'Outcome');
      assert.ok(outcome, 'Missing matching Vault Outcome event');
      assert.equal(
        outcome.args.workflow,
        dispatch.workflow,
        'Outcome workflow differs from dispatch',
      );
      assert.equal(outcome.args.epoch, dispatch.epoch, 'Outcome epoch differs from dispatch');
      assert.equal(outcome.args.status, skipped ? 2 : 1, 'Wrong Vault outcome status');
      assert.equal(outcome.args.path, run.path, 'Wrong settlement path');

      const steps = events.filter(({ eventName }) => eventName === 'Step');
      const outgoing = tokenTransfers(logs, usdc).filter(({ args }) =>
        isAddressEqual(args.from, vault),
      );
      if (skipped) {
        assert.equal(spent, 0n, 'Skipped run must record zero USDC spend');
        assert.equal(outcome.args.reason, weeklyBudgetExceeded, 'Wrong reason for the skip');
        assert.equal(steps.length, 0, 'Skipped run recorded an action');
        assert.equal(outgoing.length, 0, 'Skipped run paid out USDC');
        return;
      }
      assert.equal(steps.length, 1, 'Expected a single recorded step');
      const step = steps[0].args;
      assert.equal(step.spent, spent, 'Wrong USDC spend');
      assert.equal(outgoing.length, 1, 'Expected a single USDC transfer out of the Vault');
      assert.equal(outgoing[0].args.value, spent, 'USDC transfer differs from the step spend');

      if (sweep) {
        assert.ok(input, 'Cannot verify the sweep without the exact origin transfer');
        const observation = events.find(({ eventName }) => eventName === 'Observation');
        assert.ok(observation, 'Missing Vault Observation event');
        assert.equal(
          observation.args.value,
          input.value,
          'Observation amount differs from the origin transfer',
        );
        assert.ok(
          isAddressEqual(observation.args.actor, run.watched ? input.to : input.from),
          'Observation actor differs from the origin transfer',
        );
        assert.equal(step.kind, workflowV2Action.send, 'Expected a send step');
        assert.ok(
          isAddressEqual(step.account, evidence.recipient),
          'Wrong recipient in Vault Step',
        );
        assert.ok(
          isAddressEqual(outgoing[0].args.to, evidence.recipient),
          'Wrong recipient in USDC Transfer',
        );
      } else {
        assert.equal(step.kind, workflowV2Action.buy, 'Expected a buy step');
        assert.ok(isAddressEqual(step.account, vault), 'Vault is not the swap recipient');
        assert.ok(step.received > 0n, 'Vault Step recorded no WETH received');
        if (run.receivedWethBaseUnits !== undefined) {
          assert.equal(step.received, BigInt(run.receivedWethBaseUnits), 'Wrong WETH received');
        }
        const incoming = tokenTransfers(logs, weth).filter(({ args }) =>
          isAddressEqual(args.to, vault),
        );
        assert.equal(incoming.length, 1, 'Expected a single WETH transfer into the Vault');
        assert.equal(
          incoming[0].args.value,
          step.received,
          'WETH transfer differs from the Vault Step',
        );
      }
    },
  );
}

for (const [mode, evidence] of [
  ['mainnet', mainnet],
  ['testnet', testnet],
]) {
  assert.equal(evidence.network, mode);
  const automation = automationChainFor(mode);
  assert.equal(evidence.automationChainId, automation);
  const chains = Object.values(evidence.chains);
  const funds = fundsChainsFor(mode);
  assert.deepEqual(chains.map(({ chainId }) => chainId).sort(), [...funds].sort());
  await Promise.all(
    [automation, ...funds].map(async (id) => {
      const { name, rpcUrl } = getChain(id);
      const client = createPublicClient({ transport: http(rpcUrl) });
      assert.equal(await client.getChainId(), id, `${name} RPC returned the wrong chain ID`);
      clients.set(id, client);
    }),
  );

  const smokeRunIds = new Set();
  await Promise.all(
    chains.map(async (record) => {
      const { chainId, retiredStaleWorkflows, sweep, schedule } = record;
      for (const retired of retiredStaleWorkflows) {
        await checkCleanup(chainId, automation, `Retired workflow ${retired.workflowId}`, retired);
      }
      assert.equal(sweep.runs.length, 2, 'Expected both documented sweep branches');
      for (const recipe of [sweep, { ...schedule, runs: [schedule.run] }]) {
        await checkReceipt(
          chainId,
          `${recipe.title} authorization`,
          recipe.authorizationTransaction,
        );
        await checkCleanup(chainId, automation, recipe.title, recipe.cleanup);
        for (const [index, run] of recipe.runs.entries()) {
          assert.ok(!smokeRunIds.has(run.runId), 'Duplicate smoke run');
          smokeRunIds.add(run.runId);
          const proof = mode === 'mainnet' ? publishedById.get(run.runId) : undefined;
          if (mode === 'mainnet') assert.ok(proof, `Missing published run ${run.runId}`);
          if (proof) {
            for (const key of [
              'originTransaction',
              'lasnaTransaction',
              'destinationTransaction',
              'path',
              'status',
            ]) {
              assert.equal(proof[key], run[key], `Published ${key} differs from smoke evidence`);
            }
            assert.equal(proof.programHash, recipe.programHash);
            assert.equal(proof.chain, chainId);
            assert.equal(proof.originChain, recipe === sweep ? chainId : automation);
            assert.ok(proof.vault && isAddressEqual(proof.vault, record.vault));
          }
          await checkRun(
            evidence,
            record,
            recipe,
            run,
            `${getChain(chainId).name} ${recipe.title} #${index + 1}`,
            proof,
          );
        }
      }
    }),
  );

  if (mode === 'mainnet') {
    for (const raw of published.runs.filter(({ id }) => !smokeRunIds.has(id))) {
      const proof = publishedById.get(raw.id);
      const record = evidence.chains[proof.chain];
      assert.ok(proof.vault && isAddressEqual(proof.vault, record.vault));
      assert.equal(
        proof.originChain,
        proof.chain,
        'Expected the sweep to start on its settlement chain',
      );
      assert.ok(
        raw.inputUsdcBaseUnits && raw.spentUsdcBaseUnits,
        'Missing published sweep amounts',
      );
      await checkRun(
        evidence,
        record,
        proof,
        { ...raw, runId: proof.id },
        'Featured income sweep',
        proof,
      );
    }
  }
}

const datedMainnet = dated.mainnet;
const { chain: datedChain, runs: datedRuns } = datedMainnet;
assert.ok(isAddressEqual(datedMainnet.agent, mainnet.agent));
assert.ok(isAddressEqual(datedMainnet.vault, mainnet.chains[datedChain].vault));
assert.equal(datedRuns.length, 9, 'Expected nine dated mainnet runs');
assert.equal(new Set(datedRuns.map((run) => run.runId)).size, datedRuns.length);
const buys = datedRuns.filter((run) => run.kind === 'schedule');
const sweeps = datedRuns.filter((run) => run.kind === 'sweep');
assert.equal(buys.length, 3);
assert.equal(sweeps.length, 6);
assert.equal(sweeps.filter((run) => run.status === 'skipped').length, 1);
for (const group of [buys, sweeps]) {
  assert.equal(new Set(group.map((run) => run.utc.slice(0, 10))).size, 3);
}
for (const { workflow, epoch, programHash } of buys) {
  assert.equal(workflow, buys[0].workflow, 'Scheduled buys used different workflows');
  assert.equal(epoch, buys[0].epoch, 'Scheduled buys used different authorizations');
  assert.equal(programHash, buys[0].programHash, 'Scheduled buys used different programs');
}
for (const [index, run] of datedRuns.entries()) {
  const label = `Dated mainnet ${run.kind} #${index + 1}`;
  if (run.status === 'skipped') {
    await checkReceipt(
      datedChain,
      `${label} budget authorization`,
      run.authorizationTransaction,
      (logs) => {
        const authorized = parseEventLogs({
          abi: workflowVaultV2Abi,
          eventName: 'Authorized',
          logs,
        }).find(
          ({ address, args }) =>
            isAddressEqual(address, datedMainnet.vault) &&
            args.workflow === run.workflow &&
            args.programHash === run.programHash &&
            args.epoch === BigInt(run.epoch),
        );
        assert.ok(authorized, 'Missing matching Vault authorization');
        const limit = parseEventLogs({
          abi: workflowVaultV2Abi,
          eventName: 'WeeklyBudgetSet',
          logs,
        }).find(
          ({ address, args }) =>
            isAddressEqual(address, datedMainnet.vault) && args.workflow === run.workflow,
        );
        assert.ok(limit, 'Missing weekly budget authorization');
        assert.equal(limit.args.usdcLimit, BigInt(run.weeklyUsdcLimitBaseUnits));
      },
    );
  }
  await checkRun(
    { ...mainnet, recipient: run.recipient },
    mainnet.chains[datedChain],
    run,
    run,
    label,
  );
}

const recovery = dated.recovery;
assert.ok(isAddressEqual(recovery.agent, testnet.agent));
assert.ok(isAddressEqual(recovery.vault, testnet.chains[recovery.chain].vault));
await checkRun(
  { ...testnet, recipient: recovery.recipient },
  testnet.chains[recovery.chain],
  recovery,
  { ...recovery, status: 'confirmed' },
  'Queued testnet recovery',
);

rows.sort(
  (first, second) =>
    first.Chain.localeCompare(second.Chain) || first.Receipt.localeCompare(second.Receipt),
);
console.table(rows);
const failed = rows.filter(({ Result }) => Result === 'FAIL').length;
console.log(
  `Verified ${rows.length - failed} of ${rows.length} mainnet and testnet receipt checks.`,
);
if (failed) process.exitCode = 1;
