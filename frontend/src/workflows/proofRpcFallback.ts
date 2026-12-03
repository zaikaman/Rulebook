import {
  automationChainFor,
  BASE_SEPOLIA_CHAIN_ID,
  getChain,
  isFundsChain,
  systemContractAbi,
  workflowAgentV2Abi,
  workflowV2ReconciliationSeconds,
  workflowV2RunProofSchema,
  workflowVaultV2Abi,
  type FundsChainId,
  type NetworkMode,
  type SupportedChainId,
  type WorkflowV2RunProof,
} from '@rulebook/shared';
import {
  TransactionReceiptNotFoundError,
  getAbiItem,
  isAddressEqual,
  parseEventLogs,
  toEventSelector,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
  type TransactionReceipt,
} from 'viem';

import { configuredFundsChains, readAgent, readVault, workflowClient } from './chainV2';

const dispatched = getAbiItem({ abi: workflowAgentV2Abi, name: 'Dispatched' });
const outcomeEvent = getAbiItem({ abi: workflowVaultV2Abi, name: 'Outcome' });
// The Omni system and legacy Agent contracts emit different callback request events.
const omniCallbackTopic = '0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133';
const legacyCallbackTopic = toEventSelector('Callback(uint256,address,uint64,bytes)');
const maxChunks = 8;
const clockAllowance = 180n;
const noPath = 255;
const statuses: Partial<Record<number, WorkflowV2RunProof['status']>> = {
  1: 'confirmed',
  2: 'skipped',
  3: 'expired',
  4: 'failed',
  6: 'in grace period',
};

export interface ProofRpcContext {
  readonly owner?: Address;
  readonly agent?: Address;
  readonly vault?: Address;
  readonly chain?: FundsChainId;
  readonly dispatch?: Hex;
  readonly settlement?: Hex;
}

interface ProofChoice {
  readonly id: Hex;
  readonly context: ProofRpcContext;
}

export class ProofTransactionHasMultipleRuns extends Error {
  constructor(readonly choices: ProofChoice[]) {
    super('This transaction contains several workflow runs.');
  }
}

async function receipt(chain: SupportedChainId, hash: Hex) {
  try {
    return await workflowClient(chain).getTransactionReceipt({ hash });
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError) return null;
    throw error;
  }
}

async function recentLog<T>(
  chain: SupportedChainId,
  signal: AbortSignal,
  read: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>,
  endBlock?: bigint,
): Promise<T | undefined> {
  let to = endBlock ?? (await workflowClient(chain).getBlockNumber());
  const blocksPerChunk = chain === BASE_SEPOLIA_CHAIN_ID ? 200n : 500n;
  for (let index = 0; index < maxChunks; index++) {
    signal.throwIfAborted();
    const from = to >= blocksPerChunk ? to - blocksPerChunk + 1n : 0n;
    const match = (await read(from, to)).at(-1);
    if (match || from === 0n) return match;
    to = from - 1n;
  }
  return undefined;
}

/** Pin a cross-chain log scan to the known transaction's time window. */
async function blockNearTime(chain: SupportedChainId, timestamp: bigint, signal: AbortSignal) {
  const client = workflowClient(chain);
  const [first, latest] = await Promise.all([
    client.getBlock({ blockNumber: 0n }),
    client.getBlock({ blockTag: 'latest' }),
  ]);
  if (timestamp >= latest.timestamp) return latest.number;
  if (timestamp <= first.timestamp) return first.number;
  let low = first.number;
  let high = latest.number;
  for (let step = 0; step < 32 && high - low > 1n; step++) {
    signal.throwIfAborted();
    // Interpolate first for regularly spaced chains, then narrow reliably with bisection.
    const estimate =
      (latest.number * (timestamp - first.timestamp)) / (latest.timestamp - first.timestamp);
    const mid = step === 0 && estimate > low ? estimate : (low + high) / 2n;
    const block = await client.getBlock({ blockNumber: mid });
    const difference = block.timestamp - timestamp;
    if (difference >= -30n && difference <= 30n) return mid;
    if (difference < 0n) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return high;
}

function dispatchLogs(logs: TransactionReceipt['logs']) {
  return parseEventLogs({ abi: workflowAgentV2Abi, eventName: 'Dispatched', logs });
}

function outcomeLogs(logs: TransactionReceipt['logs']) {
  return parseEventLogs({ abi: workflowVaultV2Abi, eventName: 'Outcome', logs });
}

type Dispatch = ReturnType<typeof dispatchLogs>[number];
type Outcome = ReturnType<typeof outcomeLogs>[number];

async function registeredAgentOwner(mode: NetworkMode, agent: Address) {
  const owner = await workflowClient(automationChainFor(mode)).readContract({
    address: agent,
    abi: workflowAgentV2Abi,
    functionName: 'owner',
  });
  return isAddressEqual(await readAgent(owner, undefined, mode), agent) ? owner : null;
}

async function registeredVaultOwner(chain: FundsChainId, vault: Address) {
  const owner = await workflowClient(chain).readContract({
    address: vault,
    abi: workflowVaultV2Abi,
    functionName: 'owner',
  });
  return isAddressEqual(await readVault(owner, chain), vault) ? owner : null;
}

async function findDispatch(
  mode: NetworkMode,
  agent: Address,
  runId: Hex,
  signal: AbortSignal,
  endBlock?: bigint,
) {
  const chain = automationChainFor(mode);
  return recentLog(
    chain,
    signal,
    (fromBlock, toBlock) =>
      workflowClient(chain).getLogs({
        address: agent,
        event: dispatched,
        args: { runId },
        fromBlock,
        toBlock,
        strict: true,
      }),
    endBlock,
  );
}

async function readCallback(mode: NetworkMode, dispatch: Dispatch, tx?: TransactionReceipt | null) {
  const chain = automationChainFor(mode);
  const system = getChain(chain).systemContract;
  const logs = (tx ?? (await receipt(chain, dispatch.transactionHash)))?.logs;
  if (!logs) return undefined;
  const requests = logs.filter(
    (log) =>
      (isAddressEqual(log.address, system) && log.topics[0] === omniCallbackTopic) ||
      log.topics[0] === legacyCallbackTopic,
  );
  const index = requests.findIndex((log) => log.logIndex === dispatch.logIndex + 1);
  if (index < 0) return undefined;
  const callbacks = await workflowClient(chain).readContract({
    address: system,
    abi: systemContractAbi,
    functionName: 'getCallbacks',
    args: [BigInt(dispatch.transactionHash)],
  });
  return callbacks.find(
    (callback) =>
      callback.callbackIndex === BigInt(index) &&
      callback.destinationChainId === BigInt(dispatch.args.chain) &&
      isAddressEqual(callback.reactingContract, dispatch.address),
  );
}

async function reconstruct(
  mode: NetworkMode,
  dispatch: Dispatch,
  owner: Address,
  context: ProofRpcContext,
  signal: AbortSignal,
  knownOutcome?: Outcome,
  dispatchReceipt?: TransactionReceipt | null,
) {
  signal.throwIfAborted();
  const { runId, chain, workflow, epoch, ...origin } = dispatch.args;
  if (!isFundsChain(chain) || !configuredFundsChains(mode).includes(chain)) return null;
  if (context.chain && chain !== context.chain) return null;
  if (context.agent && !isAddressEqual(context.agent, dispatch.address)) return null;
  const vault = knownOutcome?.address ?? (await readVault(owner, chain).catch(() => undefined));
  if (context.vault && (!vault || !isAddressEqual(context.vault, vault))) return null;
  const registeredVault = vault && vault !== zeroAddress ? vault : undefined;
  const matches = (outcome: Outcome) =>
    registeredVault &&
    isAddressEqual(outcome.address, registeredVault) &&
    outcome.args.runId === runId &&
    outcome.args.workflow === workflow &&
    outcome.args.epoch === epoch;
  let outcome = knownOutcome && matches(knownOutcome) ? knownOutcome : undefined;
  const callback = !outcome
    ? await readCallback(mode, dispatch, dispatchReceipt).catch(() => undefined)
    : undefined;
  const callbackHash = callback?.destinationTxHash
    ? toHex(callback.destinationTxHash, { size: 32 })
    : undefined;
  if (!outcome && registeredVault) {
    for (const hash of new Set([context.settlement, callbackHash])) {
      signal.throwIfAborted();
      if (!hash) continue;
      const tx = await receipt(chain, hash).catch(() => null);
      outcome = tx ? outcomeLogs(tx.logs).find(matches) : undefined;
      if (outcome) break;
    }
    if (!outcome) {
      const until = origin.expiresAt + BigInt(workflowV2ReconciliationSeconds) + clockAllowance;
      const endBlock =
        dispatch.blockNumber === undefined
          ? undefined
          : await blockNearTime(chain, until, signal).catch(() => undefined);
      outcome = await recentLog(
        chain,
        signal,
        async (fromBlock, toBlock) => {
          const logs = await workflowClient(chain).getLogs({
            address: registeredVault,
            event: outcomeEvent,
            args: { runId, workflow },
            fromBlock,
            toBlock,
            strict: true,
          });
          return logs.filter(matches);
        },
        endBlock,
      ).catch(() => undefined);
    }
  }
  signal.throwIfAborted();
  const expiresAt = Number(origin.expiresAt);
  const outcomeStatus = outcome && statuses[outcome.args.status];
  const callbackFailed = Boolean(callback?.errorData && callback.errorData !== '0x');
  const awaitingOutcome = !outcomeStatus && Boolean(callbackHash) && !callbackFailed;
  const expiresAfter = expiresAt + (awaitingOutcome ? workflowV2ReconciliationSeconds : 0);
  const status =
    outcomeStatus ??
    (callbackFailed ? 'failed' : Date.now() >= expiresAfter * 1000 ? 'expired' : 'pending');
  const reason = outcome?.args.reason ?? callback?.errorData?.slice(0, 10);
  return {
    ...workflowV2RunProofSchema.parse({
      id: runId,
      chain,
      programHash: origin.programHash,
      originChain: origin.originChain,
      originTransaction: origin.originTransaction,
      originLogIndex: String(origin.originLogIndex),
      lasnaTransaction: dispatch.transactionHash,
      destinationTransaction: outcome?.transactionHash ?? callbackHash ?? null,
      vault: registeredVault,
      expiresAt,
      status,
      outcomeUnconfirmed: awaitingOutcome || undefined,
      path: outcome && outcome.args.path !== noPath ? outcome.args.path : null,
      reason: reason && reason !== '0x00000000' ? `Contract error ${reason}` : null,
    }),
    agent: dispatch.address,
    fromFallback: true as const,
  };
}

export async function readProofFromChain(
  id: Hex,
  mode: NetworkMode,
  context: ProofRpcContext,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const autoChain = automationChainFor(mode);
  const fundsChains = configuredFundsChains(mode).filter(
    (chain) => !context.chain || chain === context.chain,
  );
  if (!fundsChains.length) return null;

  // Run IDs and transaction hashes have the same shape. A dispatch receipt can disambiguate
  // them without any log scan and can carry an explicit run ID when sharing a batched receipt.
  const dispatchTx = await receipt(autoChain, context.dispatch ?? id);
  if (dispatchTx) {
    const candidates = new Map<Hex, { dispatch: Dispatch; owner: Address }>();
    for (const dispatch of dispatchLogs(dispatchTx.logs)) {
      signal.throwIfAborted();
      if (context.dispatch && dispatch.args.runId !== id) continue;
      if (!isFundsChain(dispatch.args.chain) || !fundsChains.includes(dispatch.args.chain))
        continue;
      if (context.agent && !isAddressEqual(context.agent, dispatch.address)) continue;
      const owner = await registeredAgentOwner(mode, dispatch.address).catch(() => null);
      if (!owner) continue;
      if (
        context.vault &&
        !isAddressEqual(await readVault(owner, dispatch.args.chain), context.vault)
      )
        continue;
      candidates.set(dispatch.args.runId, { dispatch, owner });
    }
    if (candidates.size > 1) {
      throw new ProofTransactionHasMultipleRuns(
        [...candidates].map(([id, { dispatch }]) => ({
          id,
          context: { ...context, agent: dispatch.address, dispatch: dispatch.transactionHash },
        })),
      );
    }
    for (const { dispatch, owner } of candidates.values()) {
      const proof = await reconstruct(
        mode,
        dispatch,
        owner,
        context,
        signal,
        undefined,
        dispatchTx,
      );
      if (proof) return proof;
    }
  }

  const settlementReceipts = await Promise.allSettled(
    fundsChains.map(async (chain) => ({
      chain,
      tx: await receipt(chain, context.settlement ?? id),
    })),
  );
  const settlements = [];
  for (const result of settlementReceipts) {
    if (result.status !== 'fulfilled' || !result.value.tx) continue;
    const { chain, tx } = result.value;
    for (const outcome of outcomeLogs(tx.logs)) {
      signal.throwIfAborted();
      if (context.settlement && outcome.args.runId !== id) continue;
      if (context.vault && !isAddressEqual(context.vault, outcome.address)) continue;
      const owner = await registeredVaultOwner(chain, outcome.address).catch(() => null);
      if (!owner) continue;
      settlements.push({ chain, tx, owner, outcome });
    }
  }
  const distinctSettlements = new Map(
    settlements.map((item) => [`${item.chain}:${item.outcome.args.runId}`, item]),
  );
  if (distinctSettlements.size > 1) {
    throw new ProofTransactionHasMultipleRuns(
      [...distinctSettlements.values()].map(({ chain, outcome }) => ({
        id: outcome.args.runId,
        context: { ...context, chain, vault: outcome.address, settlement: outcome.transactionHash },
      })),
    );
  }
  for (const { chain, tx, owner, outcome } of distinctSettlements.values()) {
    const agent = await readAgent(owner, undefined, mode);
    if (agent === zeroAddress) continue;
    const endBlock =
      tx.blockNumber === undefined
        ? undefined
        : await (async () => {
            const block = await workflowClient(chain).getBlock({ blockNumber: tx.blockNumber });
            return blockNearTime(autoChain, block.timestamp + clockAllowance, signal);
          })().catch(() => undefined);
    const dispatch = await findDispatch(mode, agent, outcome.args.runId, signal, endBlock);
    if (!dispatch || dispatch.args.chain !== chain) continue;
    if (
      dispatch.args.workflow !== outcome.args.workflow ||
      dispatch.args.epoch !== outcome.args.epoch
    )
      continue;
    const proof = await reconstruct(mode, dispatch, owner, context, signal, outcome);
    if (proof) return proof;
  }

  // Public lookup by run ID needs an Agent, a Vault, or a connected owner to scope the search.
  const vaultOwner =
    context.vault && context.chain
      ? await registeredVaultOwner(context.chain, context.vault)
      : undefined;
  const candidateOwner = vaultOwner ?? context.owner;
  const agent =
    context.agent ??
    (candidateOwner ? await readAgent(candidateOwner, undefined, mode) : undefined);
  if (!agent || agent === zeroAddress) return null;
  const owner = context.agent ? await registeredAgentOwner(mode, agent) : candidateOwner;
  if (!owner) return null;
  const dispatch = await findDispatch(mode, agent, id, signal);
  return dispatch ? reconstruct(mode, dispatch, owner, context, signal) : null;
}
