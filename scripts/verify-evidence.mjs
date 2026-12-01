import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  automationChainFor,
  fundsChainsFor,
  getChain,
  workflowAgentV2Abi,
  workflowV2RecentRunsResponseSchema,
  workflowVaultV2Abi,
} from '@rulebook/shared';
import { createPublicClient, http, isAddressEqual, parseEventLogs } from 'viem';

const evidence = JSON.parse(
  await readFile(
    new URL('../deployments/workflows-v2-mainnet-smoke.json', import.meta.url),
    'utf8',
  ),
);
const published = JSON.parse(
  await readFile(
    new URL('../deployments/workflows-v2-mainnet-proofs.json', import.meta.url),
    'utf8',
  ),
);
assert.ok(isAddressEqual(published.factory, evidence.agentFactory));
const { runs: publishedRuns } = workflowV2RecentRunsResponseSchema.parse(published);
const publishedById = new Map(publishedRuns.map((run) => [run.id, run]));
assert.equal(publishedById.size, publishedRuns.length, 'Duplicate published run');
assert.equal(evidence.network, 'mainnet');
const automationChainId = automationChainFor(evidence.network);
assert.equal(evidence.automationChainId, automationChainId);

const chains = Object.values(evidence.chains);
assert.ok(chains.length, 'The evidence contains no funds chains');
for (const { chainId } of chains) {
  assert.ok(
    fundsChainsFor(evidence.network).includes(chainId),
    `Unexpected funds chain ${chainId}`,
  );
}

const clients = new Map();
await Promise.all(
  [automationChainId, ...chains.map(({ chainId }) => chainId)].map(async (chainId) => {
    const { name, rpcUrl } = getChain(chainId);
    const client = createPublicClient({ transport: http(rpcUrl) });
    assert.equal(await client.getChainId(), chainId, `${name} RPC returned the wrong chain ID`);
    clients.set(chainId, client);
  }),
);

const checks = [];
const receipts = new Map();

function checkReceipt(chainId, label, hash, checkLogs) {
  checks.push(
    (async () => {
      const row = { Chain: getChain(chainId).name, Receipt: label, Transaction: hash };
      try {
        assert.match(hash, /^0x[0-9a-f]{64}$/i, 'Invalid transaction hash');
        const key = `${chainId}:${hash.toLowerCase()}`;
        if (!receipts.has(key)) {
          receipts.set(
            key,
            clients.get(chainId).request({ method: 'eth_getTransactionReceipt', params: [hash] }),
          );
        }
        const receipt = await receipts.get(key);
        assert.ok(receipt, 'Receipt was unavailable');
        assert.equal(
          receipt.transactionHash.toLowerCase(),
          hash.toLowerCase(),
          'Wrong receipt hash',
        );
        assert.equal(receipt.status, '0x1', 'Receipt did not succeed');
        checkLogs?.(receipt.logs);
        return { ...row, Result: 'PASS' };
      } catch (error) {
        console.error(`${row.Chain} / ${label} / ${hash}: ${error.message}`);
        return { ...row, Result: 'FAIL' };
      }
    })(),
  );
}

function checkCleanup(chainId, label, cleanup) {
  if (cleanup.vaultRevokeTransaction !== null) {
    checkReceipt(chainId, `${label} revoke`, cleanup.vaultRevokeTransaction);
  }
  if (cleanup.agentDisableTransaction !== null) {
    checkReceipt(automationChainId, `${label} disable`, cleanup.agentDisableTransaction);
  }
}

for (const { chainId, vault, retiredStaleWorkflows, sweep, schedule } of chains) {
  for (const retired of retiredStaleWorkflows) {
    checkCleanup(chainId, `Retired workflow ${retired.workflowId}`, retired);
  }

  assert.ok(sweep.runs.length, `No sweep runs recorded on chain ${chainId}`);
  for (const recipe of [
    { ...sweep, originChainId: chainId },
    { ...schedule, runs: [schedule.run], originChainId: automationChainId },
  ]) {
    checkReceipt(chainId, `${recipe.title} authorization`, recipe.authorizationTransaction);
    checkCleanup(chainId, recipe.title, recipe.cleanup);

    for (const [index, run] of recipe.runs.entries()) {
      assert.ok(publishedById.has(run.runId), `Missing release run in public proofs: ${run.runId}`);
      const label = `${getChain(chainId).name} ${recipe.title} #${index + 1}`;
      checkReceipt(recipe.originChainId, `${label} origin`, run.originTransaction);
      checkReceipt(automationChainId, `${label} Dispatched`, run.lasnaTransaction, (logs) => {
        const decisions = parseEventLogs({
          abi: workflowAgentV2Abi,
          eventName: 'Dispatched',
          logs,
        });
        assert.ok(
          decisions.some(
            ({ address, args }) =>
              isAddressEqual(address, evidence.agent) &&
              args.workflow === recipe.workflow &&
              args.programHash === recipe.programHash &&
              args.runId === run.runId &&
              args.originChain === recipe.originChainId &&
              args.originTransaction === run.originTransaction &&
              args.chain === chainId,
          ),
          `Missing matching Agent Dispatched log for run ${run.runId}`,
        );
      });
      checkReceipt(chainId, `${label} Outcome`, run.destinationTransaction, (logs) => {
        const outcomes = parseEventLogs({ abi: workflowVaultV2Abi, eventName: 'Outcome', logs });
        assert.equal(run.status, 'confirmed', 'Expected a confirmed smoke run');
        assert.ok(
          outcomes.some(
            ({ address, args }) =>
              isAddressEqual(address, vault) &&
              args.workflow === recipe.workflow &&
              args.runId === run.runId &&
              args.path === run.path &&
              args.status === 1,
          ),
          `Missing matching confirmed Vault Outcome log for run ${run.runId} on path ${run.path}`,
        );
      });
    }
  }
}

for (const run of publishedRuns) {
  const record = evidence.chains[run.chain];
  assert.equal(run.status, 'confirmed');
  assert.ok(record, `Unknown funds chain ${run.chain}`);
  const label = `Public proof ${run.id}`;
  checkReceipt(run.originChain, `${label} origin`, run.originTransaction);
  checkReceipt(automationChainId, `${label} dispatch`, run.lasnaTransaction, (logs) => {
    const dispatch = parseEventLogs({ abi: workflowAgentV2Abi, eventName: 'Dispatched', logs });
    assert.ok(
      dispatch.some(
        ({ address, args }) =>
          isAddressEqual(address, evidence.agent) &&
          args.runId === run.id &&
          args.chain === run.chain &&
          args.programHash === run.programHash &&
          args.originChain === run.originChain &&
          args.originTransaction === run.originTransaction &&
          args.originLogIndex.toString() === run.originLogIndex &&
          Number(args.expiresAt) === run.expiresAt,
      ),
      `Published run ${run.id} does not match its dispatch`,
    );
  });
  checkReceipt(run.chain, `${label} settlement`, run.destinationTransaction, (logs) => {
    const outcomes = parseEventLogs({ abi: workflowVaultV2Abi, eventName: 'Outcome', logs });
    assert.ok(
      outcomes.some(
        ({ address, args }) =>
          isAddressEqual(address, record.vault) &&
          args.runId === run.id &&
          args.path === run.path &&
          args.status === 1,
      ),
      `Published run ${run.id} does not match its outcome`,
    );
  });
}

const rows = await Promise.all(checks);
console.table(rows);
const failed = rows.filter(({ Result }) => Result === 'FAIL').length;
console.log(`Verified ${rows.length - failed} of ${rows.length} mainnet receipt checks.`);
if (failed) process.exitCode = 1;
