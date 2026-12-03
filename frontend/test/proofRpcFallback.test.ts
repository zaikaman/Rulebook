import {
  LASNA_CHAIN_ID,
  UNICHAIN_SEPOLIA_CHAIN_ID,
  automationChainFor,
  getChain,
  workflowAgentV2Abi,
  workflowV2RunProofSchema,
  workflowVaultV2Abi,
} from '@rulebook/shared';
import {
  TransactionReceiptNotFoundError,
  encodeAbiParameters,
  encodeEventTopics,
  parseAbiParameters,
  type Hex,
} from 'viem';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { workflowClient, readAgent, readVault } = vi.hoisted(() => ({
  workflowClient: vi.fn(),
  readAgent: vi.fn(),
  readVault: vi.fn(),
}));
vi.mock('../src/workflows/chainV2', () => ({
  workflowClient,
  readAgent,
  readVault,
  configuredFundsChains: () => [1301],
}));

import { readProofFromChain } from '../src/workflows/proofRpcFallback';
import { bundledRunProofs, readRunProof } from '../src/workflows/runProof';

const owner = '0x0000000000000000000000000000000000000001';
const agent = '0x0000000000000000000000000000000000000002';
const vault = '0x0000000000000000000000000000000000000003';
const hash = (byte: string) => `0x${byte.repeat(32)}` as Hex;
const runId = hash('11');
const workflow = hash('22');
const programHash = hash('33');
const origin = hash('44');
const dispatchTx = hash('55');
const settlementTx = hash('66');
const unrelatedTx = hash('77');
const expiresAt = 1_799_000_000n;
const settlementChain = UNICHAIN_SEPOLIA_CHAIN_ID;
const dispatched = {
  address: agent,
  logIndex: 2,
  transactionHash: dispatchTx,
  topics: encodeEventTopics({
    abi: workflowAgentV2Abi,
    eventName: 'Dispatched',
    args: { workflow, runId, programHash },
  }),
  data: encodeAbiParameters(parseAbiParameters('uint32, bytes32, uint64, uint32, uint64, uint64'), [
    settlementChain,
    origin,
    7n,
    settlementChain,
    2n,
    expiresAt,
  ]),
  args: {
    workflow,
    runId,
    programHash,
    originChain: settlementChain,
    originTransaction: origin,
    originLogIndex: 7n,
    chain: settlementChain,
    epoch: 2n,
    expiresAt,
  },
};
const outcome = {
  address: vault,
  logIndex: 4,
  transactionHash: settlementTx,
  topics: encodeEventTopics({
    abi: workflowVaultV2Abi,
    eventName: 'Outcome',
    args: { workflow, runId },
  }),
  data: encodeAbiParameters(parseAbiParameters('uint64, uint8, uint8, bytes4'), [
    2n,
    1,
    3,
    '0x00000000',
  ]),
};
const requestLog = {
  address: getChain(LASNA_CHAIN_ID).systemContract,
  logIndex: 3,
  topics: ['0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133'],
};

const missingReceipt = async ({ hash }: { hash: Hex }) => {
  throw new TransactionReceiptNotFoundError({ hash });
};
const automation = {
  getTransactionReceipt: vi.fn(),
  getBlockNumber: vi.fn(),
  getBlock: vi.fn(),
  getLogs: vi.fn(),
  readContract: vi.fn(),
};
const funds = {
  getTransactionReceipt: vi.fn(),
  getBlockNumber: vi.fn(),
  getBlock: vi.fn(),
  getLogs: vi.fn(),
  readContract: vi.fn(),
};

beforeEach(() => {
  vi.resetAllMocks();
  workflowClient.mockImplementation((chain: number) =>
    chain === LASNA_CHAIN_ID ? automation : funds,
  );
  readAgent.mockResolvedValue(agent);
  readVault.mockResolvedValue(vault);
  automation.getTransactionReceipt.mockImplementation(missingReceipt);
  funds.getTransactionReceipt.mockImplementation(missingReceipt);
  automation.getBlockNumber.mockResolvedValue(1000n);
  funds.getBlockNumber.mockResolvedValue(800n);
  automation.getLogs.mockResolvedValue([dispatched]);
  funds.getLogs.mockResolvedValue([]);
  funds.readContract.mockResolvedValue(owner);
  automation.readContract.mockImplementation(async ({ functionName }: { functionName: string }) => {
    if (functionName === 'owner') return owner;
    if (functionName !== 'getCallbacks') throw new Error(`Unexpected call ${functionName}`);
    return [
      {
        reactingContract: agent,
        callbackIndex: 1n,
        destinationChainId: BigInt(settlementChain),
        destinationTxHash: BigInt(unrelatedTx),
        errorData: '0x',
      },
      {
        reactingContract: agent,
        callbackIndex: 0n,
        destinationChainId: BigInt(settlementChain),
        destinationTxHash: BigInt(settlementTx),
        errorData: '0x',
      },
    ];
  });
});

afterEach(() => vi.restoreAllMocks());

it.each(['testnet', 'mainnet'] as const)(
  'returns bundled %s proofs without RPC or indexer access',
  async (mode) => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const bundled = bundledRunProofs(mode)[0]!;
    expect(bundledRunProofs(mode).every((run) => getChain(run.chain).network === mode)).toBe(true);
    expect(automationChainFor(mode)).toBeDefined();
    const proof = await readRunProof(bundled.id, mode, {}, new AbortController().signal);
    expect(proof).toEqual(bundled);
    expect(proof?.fromFallback).toBe(true);
    expect(workflowClient).not.toHaveBeenCalled();
  },
);

it('matches the exact callback and verifies its Vault outcome from a dispatch transaction hash', async () => {
  automation.getTransactionReceipt.mockResolvedValueOnce({ logs: [dispatched, requestLog] });
  funds.getTransactionReceipt.mockResolvedValueOnce({ logs: [outcome] });
  const proof = await readProofFromChain(dispatchTx, 'testnet', {}, new AbortController().signal);
  expect(workflowV2RunProofSchema.parse(proof)).toMatchObject({
    id: runId,
    lasnaTransaction: dispatchTx,
    originTransaction: origin,
    originLogIndex: '7',
    destinationTransaction: settlementTx,
    status: 'confirmed',
    path: 3,
    vault,
    programHash,
  });
  expect(funds.getTransactionReceipt).toHaveBeenCalledWith({ hash: settlementTx });
  expect(funds.getLogs).not.toHaveBeenCalled();
});

it('scans an Agent for the matching dispatch when given a settlement transaction hash', async () => {
  funds.getTransactionReceipt.mockResolvedValueOnce({ logs: [outcome] });
  const proof = await readProofFromChain(
    settlementTx,
    'testnet',
    { chain: settlementChain },
    new AbortController().signal,
  );
  expect(proof).toMatchObject({ id: runId, status: 'confirmed', agent });
  expect(automation.getLogs).toHaveBeenCalledWith(
    expect.objectContaining({ address: agent, args: { runId }, fromBlock: 501n, toBlock: 1000n }),
  );
});

it('requires a matching run inside a shared dispatch receipt', async () => {
  automation.getTransactionReceipt.mockResolvedValueOnce({ logs: [dispatched, requestLog] });
  expect(
    await readProofFromChain(
      hash('99'),
      'testnet',
      { dispatch: dispatchTx },
      new AbortController().signal,
    ),
  ).toBeNull();
});

it('uses the run window to find an older Vault outcome when the system has no callbacks', async () => {
  const genesis = expiresAt - 1_000n;
  const mined = { ...dispatched, blockNumber: 300n };
  automation.getTransactionReceipt.mockResolvedValueOnce({ logs: [mined, requestLog] });
  automation.readContract.mockImplementation(async ({ functionName }: { functionName: string }) =>
    functionName === 'owner' ? owner : [],
  );
  funds.getBlock.mockImplementation(async ({ blockNumber }: { blockNumber?: bigint }) => {
    const number = blockNumber ?? 200_000n;
    return { number, timestamp: genesis + 2n * number };
  });
  funds.getLogs.mockResolvedValueOnce([
    { ...outcome, args: { workflow, runId, epoch: 2n, status: 1, path: 3, reason: '0x00000000' } },
  ]);
  const proof = await readProofFromChain(dispatchTx, 'testnet', {}, new AbortController().signal);
  expect(proof).toMatchObject({
    id: runId,
    status: 'confirmed',
    destinationTransaction: settlementTx,
  });
  expect(funds.getLogs).toHaveBeenCalledWith(
    expect.objectContaining({ fromBlock: 241n, toBlock: 740n }),
  );
});

it('offers individual proof links when one receipt dispatched several runs', async () => {
  const other = hash('aa');
  const secondDispatch = {
    ...dispatched,
    logIndex: 5,
    args: { ...dispatched.args, runId: other },
    topics: encodeEventTopics({
      abi: workflowAgentV2Abi,
      eventName: 'Dispatched',
      args: { workflow, runId: other, programHash },
    }),
  };
  automation.getTransactionReceipt.mockResolvedValueOnce({
    logs: [dispatched, requestLog, secondDispatch],
  });
  await expect(
    readProofFromChain(dispatchTx, 'testnet', {}, new AbortController().signal),
  ).rejects.toMatchObject({
    choices: [
      { id: runId, context: { dispatch: dispatchTx, agent } },
      { id: other, context: { dispatch: dispatchTx, agent } },
    ],
  });
});
