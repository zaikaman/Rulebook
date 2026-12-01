import {
  healthSchema,
  LASNA_CHAIN_ID,
  UNICHAIN_SEPOLIA_CHAIN_ID,
  workflowDeploymentKey,
  type WorkflowV2Deployment,
} from '@rulebook/shared';
import { createClient } from '@supabase/supabase-js';
import type { PublicClient } from 'viem';
import { expect, it, vi } from 'vitest';

import { buildIndexerHealth, buildRpcHealthChecks, buildServer } from '../src/server.js';

const factory = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const deployment = {
  lasna: { factory, startBlock: 1 },
  unichain: { factory, startBlock: 1 },
} satisfies WorkflowV2Deployment;
const scope = workflowDeploymentKey(LASNA_CHAIN_ID, factory);

it.each([
  {
    scenario: 'caught up',
    cursor: 980,
    age: 1,
    rpc: true,
    status: 'ok',
    backlog: 'caught_up',
    behind: 0,
  },
  {
    scenario: 'within polling tolerance',
    cursor: 975,
    age: 1,
    rpc: true,
    status: 'ok',
    backlog: 'within_tolerance',
    behind: 5,
  },
  {
    scenario: 'actively backfilling',
    cursor: 500,
    age: 1,
    rpc: true,
    status: 'degraded',
    backlog: 'lagging',
    behind: 480,
  },
  {
    scenario: 'stalled at the confirmed head',
    cursor: 980,
    age: 310,
    rpc: true,
    status: 'degraded',
    backlog: 'caught_up',
    behind: 0,
  },
  {
    scenario: 'missing cursor',
    cursor: null,
    age: 1,
    rpc: true,
    status: 'degraded',
    backlog: 'missing_cursor',
    behind: null,
  },
  {
    scenario: 'RPC unavailable',
    cursor: 980,
    age: 1,
    rpc: false,
    status: 'degraded',
    backlog: 'rpc_unavailable',
    behind: null,
  },
])(
  'reports indexer health when $scenario',
  async ({ cursor, age, rpc, status, backlog, behind }) => {
    const updatedAt = new Date(Date.now() - age * 1000).toISOString();
    const fetchCursors = vi.fn(async () =>
      Response.json([
        {
          deployment: scope,
          chain: UNICHAIN_SEPOLIA_CHAIN_ID,
          block_number: 988,
          updated_at: updatedAt,
        },
        ...(cursor === null
          ? []
          : [
              {
                deployment: scope,
                chain: LASNA_CHAIN_ID,
                block_number: cursor,
                updated_at: updatedAt,
              },
            ]),
        {
          deployment: 'old deployment',
          chain: LASNA_CHAIN_ID,
          block_number: 980,
          updated_at: updatedAt,
        },
      ]),
    );
    const db = createClient('https://example.supabase.co', 'test-key', {
      global: { fetch: fetchCursors },
    });
    const lasnaHead = vi.fn(async () => {
      if (!rpc) throw new Error('RPC unavailable');
      return 1000n;
    });
    const unichainHead = vi.fn(async () => 1000n);
    const clients = {
      lasna: { getBlockNumber: lasnaHead } as unknown as PublicClient,
      unichain: { getBlockNumber: unichainHead } as unknown as PublicClient,
    };
    const { app } = buildServer(
      {
        config: {
          PORT: 8787,
          NODE_ENV: 'test',
          SUPABASE_URL: 'https://example.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: 'unused',
          LASNA_RPC_URL: 'https://lasna-rpc.rnk.dev/',
          UNICHAIN_RPC_URL: 'https://sepolia.unichain.org',
          INDEXER_ENABLED: true,
          corsOrigins: [],
        },
        databaseReachable: async () => true,
        rpcHealth: () => buildRpcHealthChecks(clients, deployment),
        indexerHealth: () => buildIndexerHealth(db, deployment),
      },
      { logger: false },
    );

    try {
      const [first, concurrent] = await Promise.all([
        app.inject({ url: '/health' }),
        app.inject({ url: '/health' }),
      ]);
      const cached = await app.inject({ url: '/health' });
      expect(first.statusCode).toBe(200);
      expect(concurrent.json()).toEqual(first.json());
      expect(cached.json()).toEqual(first.json());
      expect(fetchCursors).toHaveBeenCalledTimes(1);
      expect(lasnaHead).toHaveBeenCalledTimes(1);
      expect(unichainHead).toHaveBeenCalledTimes(1);

      const payload = healthSchema.parse(first.json());
      expect(payload.status).toBe(status);
      expect(payload.indexer.lag_seconds).toBeGreaterThanOrEqual(age);
      expect(payload.indexer.lag_seconds).toBeLessThan(age + 10);
      expect(payload.indexer.backlog).toEqual([
        {
          chain_id: LASNA_CHAIN_ID,
          deployment: scope,
          cursor_block: cursor,
          confirmed_head: rpc ? 980 : null,
          behind_blocks: behind,
          status: backlog,
        },
        {
          chain_id: UNICHAIN_SEPOLIA_CHAIN_ID,
          deployment: scope,
          cursor_block: 988,
          confirmed_head: 988,
          behind_blocks: 0,
          status: 'caught_up',
        },
      ]);
      expect(first.json().chains[0]).toEqual({ chain_id: LASNA_CHAIN_ID, rpc_ok: rpc });
    } finally {
      await app.close();
    }
  },
);
