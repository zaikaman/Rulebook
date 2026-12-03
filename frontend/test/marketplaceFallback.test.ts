import {
  UNICHAIN_SEPOLIA_CHAIN_ID,
  createWorkflowV2Recipe,
  encodeWorkflowV2,
  workflowAgentFactoryV2Abi,
  workflowV2Trigger,
} from '@rulebook/shared';
import { decodeFunctionData, encodeFunctionResult, keccak256, zeroHash, type Hex } from 'viem';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { call, readContract } = vi.hoisted(() => ({ call: vi.fn(), readContract: vi.fn() }));
vi.mock('../src/lib/wagmi', () => ({ publicClientFor: () => ({ call, readContract }) }));

import { getV2Listing, readMarketplaceFromChain } from '../src/workflows/listingV2';
import {
  WORKFLOW_V2_AGENT_FACTORY_ADDRESS,
  WORKFLOW_V2_VAULT_FACTORY_ADDRESS,
} from '../e2e/fixtureConfig';

const owner = '0x0000000000000000000000000000000000000001';
const agent = '0x0000000000000000000000000000000000000002';
const workflow = `0x${'ab'.repeat(32)}` as Hex;
const program = encodeWorkflowV2(
  createWorkflowV2Recipe('recurring-transfer', {
    intervalSeconds: '3600',
    sendUsdc: '10',
    recipient: owner,
  }),
);
const hash = keccak256(program);
const listingCall = { abi: workflowAgentFactoryV2Abi, functionName: 'listings' } as const;

beforeEach(() => {
  vi.stubEnv(
    'VITE_WORKFLOW_V2_DEPLOYMENT',
    JSON.stringify({
      lasna: { factory: WORKFLOW_V2_AGENT_FACTORY_ADDRESS, startBlock: 1 },
      unichain: { factory: WORKFLOW_V2_VAULT_FACTORY_ADDRESS, startBlock: 1 },
    }),
  );
  call.mockImplementation(async ({ data }: { data: Hex }) => {
    const input = decodeFunctionData({ abi: listingCall.abi, data });
    if (input.functionName !== 'listings') throw new Error('Unexpected function call');
    const [id] = input.args;
    return {
      data: encodeFunctionResult({
        ...listingCall,
        result: [owner, agent, workflow, id === 4n ? zeroHash : hash, id !== 3n],
      }),
    };
  });
  readContract.mockImplementation(async ({ functionName }: { functionName: string }) => {
    if (functionName === 'listingCount') return 4n;
    if (functionName === 'publication')
      return [hash, UNICHAIN_SEPOLIA_CHAIN_ID, 'Recurring transfer'];
    if (functionName === 'programs') return program;
    throw new Error(`Unexpected contract read ${functionName}`);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('pages backwards across invisible and superseded listings', async () => {
  const first = await readMarketplaceFromChain('testnet', null, 1);
  expect(first).toMatchObject({
    indexerOffline: true,
    nextCursor: '2',
    listings: [{ id: '2', program_hash: hash }],
  });
  expect(await readMarketplaceFromChain('testnet', first.nextCursor, 1)).toMatchObject({
    nextCursor: null,
    listings: [{ id: '1' }],
  });
});

it('verifies fallback programs and preserves the online 404 syncing state', async () => {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(null, { status: 503 }));
  const { signal } = new AbortController();
  expect(await getV2Listing('1', 'testnet', signal)).toMatchObject({
    fromFallback: true,
    program,
    trigger: workflowV2Trigger.schedule,
  });
  await expect(getV2Listing('3', 'testnet', signal)).rejects.toMatchObject({ kind: 'unavailable' });
  await expect(getV2Listing('4', 'testnet', signal)).rejects.toMatchObject({ kind: 'unverified' });
  readContract
    .mockResolvedValueOnce([hash, UNICHAIN_SEPOLIA_CHAIN_ID, 'Recurring transfer'])
    .mockResolvedValueOnce('0x12');
  await expect(getV2Listing('1', 'testnet', signal)).rejects.toMatchObject({ kind: 'unverified' });
  fetch.mockResolvedValueOnce(
    new Response(JSON.stringify({ message: 'syncing' }), { status: 404 }),
  );
  await expect(getV2Listing('1', 'testnet', signal)).rejects.toMatchObject({ kind: 'syncing' });
});

it('keeps previously published programs copyable after the live workflow changes', async () => {
  vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
  readContract.mockResolvedValueOnce([zeroHash, UNICHAIN_SEPOLIA_CHAIN_ID, 'Current title']);
  expect(await getV2Listing('1', 'testnet', new AbortController().signal)).toMatchObject({
    title: 'Published workflow #1',
    program,
    program_hash: hash,
    fromFallback: true,
  });
});
