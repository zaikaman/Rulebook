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
import { createPublicClient, erc20Abi, http, isAddressEqual, parseEventLogs } from 'viem';

const readRecord = async (name) =>
  JSON.parse(await readFile(new URL(`../deployments/${name}.json`, import.meta.url), 'utf8'));
const [mainnet, testnet, published] = await Promise.all([
  readRecord('workflows-v2-mainnet-smoke'),
  readRecord('workflows-v2-smoke'),
  readRecord('workflows-v2-mainnet-proofs'),
]);
const { runs: publishedRuns } = workflowV2RecentRunsResponseSchema.parse(published);
const publishedById = new Map(publishedRuns.map((run) => [run.id, run]));
assert.equal(publishedById.size, publishedRuns.length, 'Duplicate published run');
assert.ok(isAddressEqual(published.factory, mainnet.agentFactory));

const clients = new Map();
const receipts = new Map();
const rows = [];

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
    const result = check?.(receipt.logs);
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
  const originChain = sweep ? chainId : automation;
  const id = run.runId;
  const { usdc, weth } = getChain(chainId);
  const spent = BigInt(run.spentUsdcBaseUnits);
  assert.equal(run.status, 'confirmed');

  const dispatch = await checkReceipt(
    automation,
    `${label} Dispatch`,
    run.lasnaTransaction,
    (logs) => {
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
      if (proof) {
        assert.equal(
          proof.originLogIndex,
          match.args.originLogIndex.toString(),
          'Wrong published origin log index',
        );
        assert.equal(proof.expiresAt, Number(match.args.expiresAt), 'Wrong published expiry');
      }
      return match.args;
    },
  );

  const input = await checkReceipt(
    originChain,
    `${label} origin`,
    run.originTransaction,
    (logs) => {
      if (!sweep) return undefined;
      assert.ok(dispatch, 'Cannot verify the origin log without a matching dispatch');
      const transfer = tokenTransfers(logs, usdc).find(
        ({ logIndex }) => BigInt(logIndex) === dispatch.originLogIndex,
      );
      assert.ok(transfer, 'Dispatched origin log is not a USDC Transfer');
      assert.ok(
        isAddressEqual(transfer.args.to, vault),
        'Origin transfer did not reach the expected Vault',
      );
      assert.equal(transfer.args.value, BigInt(run.inputUsdcBaseUnits), 'Wrong input amount');
      return transfer.args;
    },
  );

  await checkReceipt(chainId, `${label} settlement`, run.destinationTransaction, (logs) => {
    assert.ok(dispatch, 'Cannot verify settlement without a matching dispatch');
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
    assert.equal(outcome.args.status, 1, 'Vault did not confirm the run');
    assert.equal(outcome.args.path, run.path, 'Wrong settlement path');

    const steps = events.filter(({ eventName }) => eventName === 'Step');
    assert.equal(steps.length, 1, 'Expected a single recorded step');
    const step = steps[0].args;
    assert.equal(step.spent, spent, 'Wrong USDC spend');
    const outgoing = tokenTransfers(logs, usdc).filter(({ args }) =>
      isAddressEqual(args.from, vault),
    );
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
        isAddressEqual(observation.args.actor, input.from),
        'Observation sender differs from the origin transfer',
      );
      assert.equal(step.kind, workflowV2Action.send, 'Expected a send step');
      assert.ok(isAddressEqual(step.account, evidence.recipient), 'Wrong recipient in Vault Step');
      assert.ok(
        isAddressEqual(outgoing[0].args.to, evidence.recipient),
        'Wrong recipient in USDC Transfer',
      );
    } else {
      assert.equal(step.kind, workflowV2Action.buy, 'Expected a buy step');
      assert.ok(isAddressEqual(step.account, vault), 'Vault is not the swap recipient');
      assert.ok(step.received > 0n, 'Vault Step recorded no WETH received');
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
  });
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
