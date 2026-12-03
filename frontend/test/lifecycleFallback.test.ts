import {
  BASE_SEPOLIA_CHAIN_ID,
  LASNA_CHAIN_ID,
  UNICHAIN_SEPOLIA_CHAIN_ID,
  createWorkflowV2Recipe,
  encodeWorkflowV2,
} from '@rulebook/shared';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keccak256, zeroHash, type Hex } from 'viem';

const { publicClientFor } = vi.hoisted(() => ({ publicClientFor: vi.fn() }));
vi.mock('../src/lib/wagmi', () => ({ publicClientFor }));

import { readWorkflowPage } from '../src/workflows/lifecycle';
import {
  WORKFLOW_V2_AGENT_FACTORY_ADDRESS,
  WORKFLOW_V2_BASE_VAULT_FACTORY_ADDRESS,
  WORKFLOW_V2_VAULT_FACTORY_ADDRESS,
} from '../e2e/fixtureConfig';

const owner = '0x0000000000000000000000000000000000000001';
const agent = '0x0000000000000000000000000000000000000002';
const vault = '0x0000000000000000000000000000000000000003';
const active = `0x${'ab'.repeat(32)}` as Hex;
const staged = `0x${'cd'.repeat(32)}` as Hex;
const program = encodeWorkflowV2(
  createWorkflowV2Recipe('recurring-transfer', {
    intervalSeconds: '3600',
    sendUsdc: '1',
    recipient: owner,
  }),
);
const programHash = keccak256(program);

function installContractReads() {
  publicClientFor.mockImplementation((chain: number) => ({
    readContract: async ({ functionName, args }: { functionName: string; args?: Hex[] }) => {
      if (chain === BASE_SEPOLIA_CHAIN_ID) throw new Error('Base Sepolia RPC offline');
      switch (functionName) {
        case 'agentOf':
          return agent;
        case 'vaultOf':
          return vault;
        case 'workflowIds':
          return chain === LASNA_CHAIN_ID ? [active] : [active, staged];
        case 'entries':
          return args?.[0] === active
            ? [programHash, 1n, 0n, 0n, 1, UNICHAIN_SEPOLIA_CHAIN_ID, 0n, 0n]
            : [zeroHash, 0n, 0n, 0n, 0, 0, 0n, 0n];
        case 'authorizations':
          return [programHash, 1n, zeroHash, true];
        case 'weeklyBudget':
          return [0n, 0n, 0n, 0n, 0n, 0n, 0n, 0];
        case 'workflowMemory':
          return [0n, 0n, 0n, 0n, 0n, 0n, 0n, false];
        case 'programs':
          return program;
        case 'titles':
          return args?.[0] === active ? 'Active workflow' : 'Vault-only workflow';
        default:
          throw new Error(`Unexpected contract read ${functionName}`);
      }
    },
  }));
}

beforeEach(() =>
  vi.stubEnv(
    'VITE_WORKFLOW_V2_DEPLOYMENT',
    JSON.stringify({
      lasna: { factory: WORKFLOW_V2_AGENT_FACTORY_ADDRESS, startBlock: 1 },
      unichain: { factory: WORKFLOW_V2_VAULT_FACTORY_ADDRESS, startBlock: 1 },
      base: { factory: WORKFLOW_V2_BASE_VAULT_FACTORY_ADDRESS, startBlock: 1 },
    }),
  ),
);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  publicClientFor.mockReset();
});

it.each(['503', 'network error'])(
  'hydrates Agent and Vault workflows after a %s',
  async (failure) => {
    installContractReads();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      if (failure === '503') return new Response(null, { status: 503 });
      throw new TypeError('Failed to fetch');
    });
    const page = await readWorkflowPage(
      owner,
      'testnet',
      'current',
      null,
      new AbortController().signal,
    );
    expect(page).toMatchObject({
      indexerOffline: true,
      source: 'rpc',
      total: 2,
      failedChains: [BASE_SEPOLIA_CHAIN_ID],
    });
    expect(page.workflows).toMatchObject([
      { id: active, active: true, title: 'Active workflow', program },
      { id: staged, staged: true, title: 'Vault-only workflow', program },
    ]);
  },
);

it('propagates a caller abort and leaves archive tags unavailable during an outage', async () => {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(null, { status: 503 }));
  const controller = new AbortController();
  controller.abort();
  await expect(
    readWorkflowPage(owner, 'testnet', 'current', null, controller.signal),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(
    await readWorkflowPage(owner, 'testnet', 'archived', null, new AbortController().signal),
  ).toMatchObject({ indexerOffline: true, items: [] });
  expect(publicClientFor).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalled();
});
