import { readdirSync, readFileSync } from 'node:fs';

import { PGlite } from '@electric-sql/pglite';
import {
  BASE_MAINNET_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
  createWorkflowV2Recipe,
  encodeWorkflowV2,
  LASNA_CHAIN_ID,
  REACTIVE_MAINNET_CHAIN_ID,
  UNICHAIN_MAINNET_CHAIN_ID,
  UNICHAIN_SEPOLIA_CHAIN_ID,
  workflowDeploymentKey,
  type WorkflowV2Deployment,
  type WorkflowV2MainnetDeployment,
} from '@rulebook/shared';
import { createClient } from '@supabase/supabase-js';
import type { FastifyBaseLogger } from 'fastify';
import {
  BaseError,
  HttpRequestError,
  keccak256,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem';
import { describe, expect, it, vi } from 'vitest';

import { WorkflowV2Indexer } from '../../src/workflows/indexerV2.js';

const LASNA_FACTORY = '0x1111111111111111111111111111111111111111' as Address;
const UNICHAIN_FACTORY = '0x2222222222222222222222222222222222222222' as Address;
const BASE_FACTORY = '0x3333333333333333333333333333333333333333' as Address;

const DEPLOYMENT: WorkflowV2Deployment = {
  lasna: { factory: LASNA_FACTORY, startBlock: 100 },
  unichain: { factory: UNICHAIN_FACTORY, startBlock: 200 },
  base: { factory: BASE_FACTORY, startBlock: 300 },
};

const silentLogger = {
  error: vi.fn(),
  warn: vi.fn(),
  info: vi.fn(),
  debug: vi.fn(),
  fatal: vi.fn(),
  trace: vi.fn(),
  child: () => silentLogger,
} as unknown as FastifyBaseLogger;

function addr(index: number): Address {
  return `0x${index.toString(16).padStart(40, '0')}` as Address;
}

function hash(byte: string): Hex {
  return `0x${byte.repeat(64)}` as Hex;
}

interface FakeDbOptions {
  cursors?: Record<number, number>;
  accounts?: Record<number, Address[]>;
  postgres?: PGlite;
}

function recordBatch(
  upserts: Array<{ table: string; rows: unknown[] }>,
  parsed: Record<string, unknown>,
) {
  upserts.push({
    table: 'workflow_v2_cursors',
    rows: [
      { deployment: parsed.p_deployment, chain: parsed.p_chain, block_number: parsed.p_block },
    ],
  });
  const events = parsed.p_events as Record<string, unknown[]>;
  const tables: Record<string, string> = { listings: 'market_listings', rebinds: 'agent_rebounds' };
  for (const [name, rows] of Object.entries(events)) {
    if (rows.length) upserts.push({ table: `workflow_v2_${tables[name] ?? name}`, rows });
  }
  return Response.json(true);
}

function createFakeDb(options: FakeDbOptions = {}) {
  const upserts: Array<{ table: string; rows: unknown[] }> = [];
  const accountPages: Array<{ chain: number; offset: number; limit: number }> = [];

  const db = createClient('https://database.example', 'fixture-key', {
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split('/').pop() ?? '';
        const method = (init?.method ?? 'GET').toUpperCase();

        if (method === 'POST') {
          const rawBody = typeof init?.body === 'string' ? init.body : '[]';
          const parsed = JSON.parse(rawBody);
          if (table === 'workflow_v2_apply_indexer_batch') {
            if (options.postgres) {
              const { rows } = await options.postgres.query<{ applied: boolean }>(
                'select workflow_v2_apply_indexer_batch($1,$2,$3,$4,$5,$6,$7,$8) as applied',
                [
                  parsed.p_deployment,
                  parsed.p_chain,
                  parsed.p_expected_block,
                  parsed.p_expected_hash,
                  parsed.p_block,
                  parsed.p_hash,
                  parsed.p_time,
                  JSON.stringify(parsed.p_events),
                ],
              );
              return Response.json(rows[0]?.applied);
            }
            return recordBatch(upserts, parsed);
          }
        }

        if (table === 'workflow_v2_cursors') {
          const chainParam = url.searchParams.get('chain') ?? '';
          const chain = Number(chainParam.replace(/^eq\./, ''));
          if (options.postgres) {
            const { rows } = await options.postgres.query(
              'select block_number, block_hash from workflow_v2_cursors where deployment = $1 and chain = $2',
              [url.searchParams.get('deployment')?.slice(3), chain],
            );
            return Response.json(rows[0] ?? null);
          }
          const block = options.cursors?.[chain];
          return Response.json(block === undefined ? null : { block_number: block });
        }

        if (table === 'workflow_v2_accounts') {
          const chainParam = url.searchParams.get('chain') ?? '';
          const chain = Number(chainParam.replace(/^eq\./, ''));
          const offset = Number(url.searchParams.get('offset') ?? '0');
          const limit = Number(url.searchParams.get('limit') ?? '1000');
          accountPages.push({ chain, offset, limit });
          const all = options.accounts?.[chain] ?? [];
          const slice = all.slice(offset, offset + limit).map((address) => ({ address }));
          return Response.json(slice);
        }

        return Response.json([]);
      },
    },
  });

  return { db, upserts, accountPages };
}

interface GetLogsCall {
  address?: Address | Address[];
  fromBlock?: bigint;
  toBlock?: bigint;
  eventNames: string[];
}

function makeClient(
  headBlock: bigint,
  handler: (call: GetLogsCall) => unknown[],
): { client: PublicClient; calls: GetLogsCall[] } {
  const calls: GetLogsCall[] = [];
  const client = {
    getBlockNumber: vi.fn(async () => headBlock),
    getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({
      timestamp: 1_700_000_000n + blockNumber,
    })),
    getLogs: vi.fn(
      async (params: {
        address?: Address | Address[];
        fromBlock?: bigint;
        toBlock?: bigint;
        events?: readonly { name?: string }[];
      }) => {
        const call: GetLogsCall = {
          address: params.address,
          fromBlock: params.fromBlock,
          toBlock: params.toBlock,
          eventNames: (params.events ?? []).map((item) => item.name ?? ''),
        };
        calls.push(call);
        return handler(call);
      },
    ),
  } as unknown as PublicClient;

  return { client, calls };
}

describe('WorkflowV2Indexer', () => {
  it('writes on-chain text containing NUL to PostgreSQL and indexes the next batch', async () => {
    const postgres = new PGlite();
    try {
      await postgres.exec('create role anon; create role authenticated; create role service_role;');
      const migrations = new URL('../../db/migrations/', import.meta.url);
      for (const name of readdirSync(migrations)
        .filter((name) => name.endsWith('.sql'))
        .sort()) {
        await postgres.exec(readFileSync(new URL(name, migrations), 'utf8'));
      }
      const agent = addr(21);
      const owner = addr(22);
      const workflow = hash('a');
      const runId = hash('b');
      const originTransaction = hash('c');
      const transactionHash = hash('d');
      const queueTransaction = hash('e');
      const canonicalHash = hash('f');
      const chain = UNICHAIN_SEPOLIA_CHAIN_ID;
      const program = encodeWorkflowV2(
        createWorkflowV2Recipe(
          'income-sweep',
          {
            minimumPaymentUsdc: '1',
            sendUsdc: '0.20',
            recipient: owner,
          },
          chain,
        ),
      );
      const programHash = keccak256(program);
      const { db } = createFakeDb({ postgres, accounts: { [LASNA_CHAIN_ID]: [agent] } });
      const first = makeClient(120n, ({ address }) =>
        address === LASNA_FACTORY
          ? [
              { eventName: 'AgentCreated', blockNumber: 100n, logIndex: 0, args: { agent, owner } },
              {
                eventName: 'Published',
                blockNumber: 100n,
                logIndex: 1,
                args: {
                  listing: 1n,
                  chain,
                  owner,
                  agent,
                  workflow,
                  programHash,
                  title: 'Pay\u0000ment',
                  description: 'Alpha\u0000Beta\u0000',
                },
              },
            ]
          : [
              {
                eventName: 'Enabled',
                address: agent,
                blockNumber: 100n,
                logIndex: 2,
                args: {
                  workflow,
                  epoch: 1n,
                  chain,
                  programHash,
                  title: 'Sweep\u0000today',
                },
              },
              {
                eventName: 'Queued',
                address: agent,
                blockNumber: 100n,
                logIndex: 3,
                transactionHash: queueTransaction,
                args: { workflow, runId, observed: 1_200_000n, actor: owner },
              },
              {
                eventName: 'QueueDropped',
                address: agent,
                blockNumber: 100n,
                logIndex: 4,
                transactionHash: queueTransaction,
                args: { workflow, runId: hash('1') },
              },
            ],
      );
      const unichain = makeClient(200n, () => []).client;
      await new WorkflowV2Indexer(
        db,
        {
          lasna: Object.assign(first.client, { readContract: vi.fn(async () => program) }),
          unichain,
        },
        DEPLOYMENT,
        silentLogger,
      ).syncOnce();
      expect((await postgres.query('select block_number from workflow_v2_cursors')).rows).toEqual([
        { block_number: 100 },
      ]);
      expect(
        (
          await postgres.query(
            'select id, workflow_id, title, description, log_index from workflow_v2_market_listings',
          )
        ).rows,
      ).toEqual([
        {
          id: '1',
          workflow_id: workflow,
          title: 'Pay\uFFFDment',
          description: 'Alpha\uFFFDBeta\uFFFD',
          log_index: 1,
        },
      ]);
      expect(
        (await postgres.query('select workflow_id, title from workflow_v2_activations')).rows,
      ).toEqual([{ workflow_id: workflow, title: 'Sweep\uFFFDtoday' }]);
      const queueActivity = () =>
        postgres.query(
          'select kind, transaction_hash, origin_transaction from workflow_v2_queue_activity where owner = $1 order by log_index',
          [owner],
        );
      expect((await queueActivity()).rows).toEqual([
        { kind: 'queued', transaction_hash: queueTransaction, origin_transaction: null },
        { kind: 'dropped', transaction_hash: queueTransaction, origin_transaction: null },
      ]);

      const later = makeClient(121n, ({ address, fromBlock }) =>
        address === LASNA_FACTORY || fromBlock !== 101n
          ? []
          : [
              {
                eventName: 'Dispatched',
                address: agent,
                blockNumber: 101n,
                logIndex: 0,
                transactionHash,
                args: {
                  workflow,
                  epoch: 1n,
                  chain,
                  programHash,
                  runId,
                  originChain: chain,
                  originTransaction,
                  originLogIndex: 4n,
                  expiresAt: 1_900_000_000n,
                },
              },
            ],
      );
      await new WorkflowV2Indexer(
        db,
        {
          lasna: Object.assign(later.client, {
            getBlock: async () => ({ hash: canonicalHash, timestamp: 1_700_000_101n }),
          }),
          unichain,
        },
        DEPLOYMENT,
        silentLogger,
      ).syncOnce();
      expect((await postgres.query('select block_number from workflow_v2_cursors')).rows).toEqual([
        { block_number: 101 },
      ]);
      expect(
        (
          await postgres.query(
            'select id, origin_transaction, origin_log_index, lasna_transaction from workflow_v2_runs',
          )
        ).rows,
      ).toEqual([
        {
          id: runId,
          origin_transaction: originTransaction,
          origin_log_index: '4',
          lasna_transaction: transactionHash,
        },
      ]);
      expect((await queueActivity()).rows).toEqual([
        {
          kind: 'queued',
          transaction_hash: queueTransaction,
          origin_transaction: originTransaction,
        },
        { kind: 'dropped', transaction_hash: queueTransaction, origin_transaction: null },
      ]);
      const deployment = workflowDeploymentKey(LASNA_CHAIN_ID, LASNA_FACTORY);
      expect(
        (
          await postgres.query('select workflow_v2_rewind($1, $2, 101, $3, 99, 99) as applied', [
            deployment,
            LASNA_CHAIN_ID,
            canonicalHash,
          ])
        ).rows,
      ).toEqual([{ applied: true }]);
      expect((await postgres.query('select block_number from workflow_v2_cursors')).rows).toEqual([
        { block_number: 99 },
      ]);
      expect((await postgres.query('select * from workflow_v2_queue_events')).rows).toEqual([]);
    } finally {
      await postgres.close();
    }
  });

  it('never calls getLogs without an address and skips event scans when no accounts exist', async () => {
    const { db, upserts } = createFakeDb();
    const lasna = makeClient(200n, () => []);
    const unichain = makeClient(300n, () => []);
    const base = makeClient(400n, () => []);

    const indexer = new WorkflowV2Indexer(
      db,
      { lasna: lasna.client, unichain: unichain.client, base: base.client },
      DEPLOYMENT,
      silentLogger,
    );

    await indexer.syncOnce();

    for (const calls of [lasna.calls, unichain.calls, base.calls]) {
      expect(calls).toHaveLength(1);
      expect(calls[0]?.address).toBeDefined();
    }
    expect(lasna.calls[0]?.address).toBe(LASNA_FACTORY);
    expect(unichain.calls[0]?.address).toBe(UNICHAIN_FACTORY);
    expect(base.calls[0]?.address).toBe(BASE_FACTORY);
    const cursorUpserts = upserts
      .filter((item) => item.table === 'workflow_v2_cursors')
      .flatMap((item) => item.rows as Array<{ deployment: string }>);
    expect(cursorUpserts).toHaveLength(3);
    expect(
      cursorUpserts.every(
        (row) => row.deployment === workflowDeploymentKey(LASNA_CHAIN_ID, LASNA_FACTORY),
      ),
    ).toBe(true);
  });

  it('namespaces deployment keys by automation chain so identical factory addresses never collide', async () => {
    const sharedFactory = addr(777);
    const testnetConfig: WorkflowV2Deployment = {
      lasna: { factory: sharedFactory, startBlock: 100 },
      unichain: { factory: UNICHAIN_FACTORY, startBlock: 200 },
    };
    const mainnetConfig: WorkflowV2MainnetDeployment = {
      reactive: { factory: sharedFactory, startBlock: 100 },
      unichain: { factory: UNICHAIN_FACTORY, startBlock: 200 },
    };
    const { db, upserts } = createFakeDb();
    const testnetIndexer = new WorkflowV2Indexer(
      db,
      {
        lasna: makeClient(150n, () => []).client,
        unichain: makeClient(250n, () => []).client,
      },
      testnetConfig,
      silentLogger,
    );
    const mainnetIndexer = new WorkflowV2Indexer(
      db,
      {
        lasna: makeClient(150n, () => []).client,
        unichain: makeClient(250n, () => []).client,
        reactiveMainnet: makeClient(150n, () => []).client,
        unichainMainnet: makeClient(250n, () => []).client,
      },
      mainnetConfig,
      silentLogger,
    );

    await Promise.all([testnetIndexer.syncOnce(), mainnetIndexer.syncOnce()]);

    const cursorRows = upserts
      .filter((item) => item.table === 'workflow_v2_cursors')
      .flatMap((item) => item.rows as Array<{ deployment: string; chain: number }>);
    expect(cursorRows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          deployment: workflowDeploymentKey(LASNA_CHAIN_ID, sharedFactory),
          chain: LASNA_CHAIN_ID,
        }),
        expect.objectContaining({
          deployment: workflowDeploymentKey(LASNA_CHAIN_ID, sharedFactory),
          chain: UNICHAIN_SEPOLIA_CHAIN_ID,
        }),
        expect.objectContaining({
          deployment: workflowDeploymentKey(REACTIVE_MAINNET_CHAIN_ID, sharedFactory),
          chain: REACTIVE_MAINNET_CHAIN_ID,
        }),
        expect.objectContaining({
          deployment: workflowDeploymentKey(REACTIVE_MAINNET_CHAIN_ID, sharedFactory),
          chain: UNICHAIN_MAINNET_CHAIN_ID,
        }),
      ]),
    );
  });

  it('includes newly created accounts in the same-range event scan and batches over 50 addresses', async () => {
    const existingVaults = Array.from({ length: 54 }, (_, index) => addr(index + 1));
    const newVault = addr(99);
    const owner = addr(200);
    const agent = addr(201);
    const workflowId = hash('1');
    const runIdA = hash('2');
    const runIdB = hash('3');
    const txA = hash('4');
    const txB = hash('5');

    const { db, upserts } = createFakeDb({
      cursors: {
        [LASNA_CHAIN_ID]: 200,
        [UNICHAIN_SEPOLIA_CHAIN_ID]: 205,
        [BASE_SEPOLIA_CHAIN_ID]: 350,
      },
      accounts: {
        [UNICHAIN_SEPOLIA_CHAIN_ID]: existingVaults,
      },
    });

    const lasna = makeClient(200n, () => []);
    const base = makeClient(350n, () => []);
    const unichain = makeClient(250n, (call) => {
      if (call.address === UNICHAIN_FACTORY) {
        return [
          {
            eventName: 'VaultCreated',
            address: UNICHAIN_FACTORY,
            blockNumber: 206n,
            logIndex: 0,
            args: { owner, agent, vault: newVault },
          },
        ];
      }
      const batch = Array.isArray(call.address) ? call.address : [];
      const found = [];
      if (batch.includes(existingVaults[0]!)) {
        found.push({
          eventName: 'Outcome',
          address: existingVaults[0]!,
          blockNumber: 208n,
          logIndex: 1,
          transactionHash: txB,
          args: {
            workflow: workflowId,
            epoch: 1n,
            runId: runIdB,
            status: 1,
            path: 2,
            reason: '0x00000000',
          },
        });
      }
      if (batch.includes(newVault)) {
        found.push({
          eventName: 'Outcome',
          address: newVault,
          blockNumber: 207n,
          logIndex: 0,
          transactionHash: txA,
          args: {
            workflow: workflowId,
            epoch: 1n,
            runId: runIdA,
            status: 1,
            path: 1,
            reason: '0x00000000',
          },
        });
      }
      return found;
    });

    const indexer = new WorkflowV2Indexer(
      db,
      { lasna: lasna.client, unichain: unichain.client, base: base.client },
      DEPLOYMENT,
      silentLogger,
    );

    await indexer.syncOnce();

    expect(unichain.calls).toHaveLength(3);
    expect(unichain.calls[0]?.address).toBe(UNICHAIN_FACTORY);
    expect(unichain.calls[1]?.address).toHaveLength(50);
    expect(unichain.calls[2]?.address).toHaveLength(5);
    expect(unichain.calls.slice(1).flatMap((call) => call.address)).toContain(newVault);

    const outcomeUpsert = upserts.find((item) => item.table === 'workflow_v2_outcomes');
    expect(outcomeUpsert?.rows).toHaveLength(2);
    expect((outcomeUpsert?.rows as Array<{ run_id: string }>).map((row) => row.run_id)).toEqual([
      runIdA,
      runIdB,
    ]);
  });

  it('paginates known accounts beyond 1000 rows without dropping addresses', async () => {
    const pagedVaults = Array.from({ length: 1005 }, (_, index) => addr(index + 1));
    const { db, accountPages } = createFakeDb({
      cursors: {
        [LASNA_CHAIN_ID]: 200,
        [UNICHAIN_SEPOLIA_CHAIN_ID]: 205,
        [BASE_SEPOLIA_CHAIN_ID]: 350,
      },
      accounts: {
        [UNICHAIN_SEPOLIA_CHAIN_ID]: pagedVaults,
      },
    });

    const lasna = makeClient(200n, () => []);
    const unichain = makeClient(250n, () => []);
    const base = makeClient(350n, () => []);

    const indexer = new WorkflowV2Indexer(
      db,
      { lasna: lasna.client, unichain: unichain.client, base: base.client },
      DEPLOYMENT,
      silentLogger,
    );

    await indexer.syncOnce();

    expect(accountPages.filter((page) => page.chain === UNICHAIN_SEPOLIA_CHAIN_ID)).toEqual([
      { chain: UNICHAIN_SEPOLIA_CHAIN_ID, offset: 0, limit: 1000 },
      { chain: UNICHAIN_SEPOLIA_CHAIN_ID, offset: 1000, limit: 1000 },
    ]);
    // 1 factory scan + ceil(1005 / 50) = 21 outcome batch scans
    expect(unichain.calls).toHaveLength(22);
    for (const call of unichain.calls) {
      expect(call.address).toBeDefined();
      if (Array.isArray(call.address)) {
        expect(call.address.length).toBeLessThanOrEqual(50);
      }
    }
  });

  it.each([
    { lane: 'factory', status: 429 },
    { lane: 'accounts', status: 429 },
    { lane: 'accounts', status: 503 },
  ])(
    'retries the same Base log span after $lane RPC failure ($status)',
    async ({ lane, status }) => {
      const { db, upserts } = createFakeDb({
        cursors: { [BASE_MAINNET_CHAIN_ID]: 299 },
        accounts: { [BASE_MAINNET_CHAIN_ID]: [addr(1), addr(2)] },
      });
      let rpcUnavailable = true;
      const base = makeClient(2_000n, ({ address }) => {
        if (rpcUnavailable && Array.isArray(address) === (lane === 'accounts')) {
          throw new BaseError('Log read failed', {
            cause: new HttpRequestError({ url: 'https://rpc.example', status }),
          });
        }
        return [];
      });
      const other = makeClient(0n, () => []).client;
      const indexer = new WorkflowV2Indexer(
        db,
        {
          lasna: other,
          unichain: other,
          reactiveMainnet: other,
          unichainMainnet: other,
          baseMainnet: base.client,
        },
        { reactive: DEPLOYMENT.lasna, unichain: DEPLOYMENT.unichain, base: DEPLOYMENT.base },
        silentLogger,
      );
      const span = { fromBlock: 300n, toBlock: 1299n };
      await indexer.syncOnce();
      expect(base.calls).toHaveLength(lane === 'factory' ? 1 : 2);
      expect(base.calls.at(-1)).toMatchObject(span);
      expect(upserts.filter(({ table }) => table === 'workflow_v2_cursors')).toEqual([]);

      rpcUnavailable = false;
      base.calls.length = 0;
      await indexer.syncOnce();
      expect(base.calls).toMatchObject([
        { ...span, address: BASE_FACTORY },
        { ...span, address: [addr(1), addr(2)] },
      ]);
      expect(upserts).toContainEqual(
        expect.objectContaining({
          table: 'workflow_v2_cursors',
          rows: [expect.objectContaining({ chain: BASE_MAINNET_CHAIN_ID, block_number: 1299 })],
        }),
      );
    },
  );

  it('halves block ranges on RPC log errors and rewinds cursor when a reorg is detected', async () => {
    const rewinds: unknown[] = [];
    const upserts: Array<{ table: string; rows: unknown[] }> = [];
    const staleHash = hash('a');
    const canonicalHash = hash('b');
    const db = createClient('https://database.example', 'fixture-key', {
      global: {
        fetch: async (input, init) => {
          const url = new URL(String(input));
          const table = url.pathname.split('/').pop() ?? '';
          const method = (init?.method ?? 'GET').toUpperCase();
          if (method === 'POST') {
            const parsed = JSON.parse(typeof init?.body === 'string' ? init.body : '[]');
            if (table === 'workflow_v2_apply_indexer_batch') return recordBatch(upserts, parsed);
            if (table === 'workflow_v2_rewind') rewinds.push(parsed);
            return Response.json(true);
          }
          if (table === 'workflow_v2_cursors') {
            const chain = Number((url.searchParams.get('chain') ?? '').replace(/^eq\./, ''));
            if (chain === UNICHAIN_SEPOLIA_CHAIN_ID) {
              return Response.json({ block_number: 250, block_hash: staleHash });
            }
            return Response.json({ block_number: 200, block_hash: canonicalHash });
          }
          return Response.json([]);
        },
      },
    });

    const unichainCalls: Array<{ from?: bigint; to?: bigint }> = [];
    const lasna = {
      getBlockNumber: vi.fn(async () => 250n),
      getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({
        timestamp: 1_700_000_000n + blockNumber,
        hash: canonicalHash,
      })),
      getLogs: vi.fn(async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        if (toBlock - fromBlock + 1n > 20n) {
          throw new Error('Log response size exceeded');
        }
        return [];
      }),
    } as unknown as PublicClient;

    const unichain = {
      getBlockNumber: vi.fn(async () => 270n),
      getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({
        timestamp: 1_700_000_000n + blockNumber,
        hash: blockNumber === 250n ? canonicalHash : staleHash,
      })),
      getLogs: vi.fn(async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
        unichainCalls.push({ from: fromBlock, to: toBlock });
        return [];
      }),
    } as unknown as PublicClient;

    const indexer = new WorkflowV2Indexer(
      db,
      { lasna, unichain },
      { lasna: DEPLOYMENT.lasna, unichain: DEPLOYMENT.unichain },
      silentLogger,
    );

    await indexer.syncOnce();

    expect(rewinds).toMatchObject([
      { p_chain: UNICHAIN_SEPOLIA_CHAIN_ID, p_block: 226, p_expected_hash: staleHash },
    ]);
    const lasnaCursor = upserts
      .filter((item) => item.table === 'workflow_v2_cursors')
      .flatMap(
        (item) =>
          item.rows as Array<{ chain: number; block_number: number; block_hash: string | null }>,
      )
      .find((row) => row.chain === LASNA_CHAIN_ID);
    expect(lasnaCursor?.block_number).toBeLessThanOrEqual(220);
  });

  it('scopes an automation-chain rewind to its own cursor', async () => {
    const rewinds: unknown[] = [];
    const staleHash = hash('c');
    const canonicalHash = hash('d');
    const db = createClient('https://database.example', 'fixture-key', {
      global: {
        fetch: async (input, init) => {
          const url = new URL(String(input));
          const table = url.pathname.split('/').pop() ?? '';
          const method = (init?.method ?? 'GET').toUpperCase();
          if (method === 'POST') {
            const parsed = JSON.parse(typeof init?.body === 'string' ? init.body : '[]');
            if (table === 'workflow_v2_rewind') rewinds.push(parsed);
            return Response.json(true);
          }
          if (table === 'workflow_v2_cursors') {
            const chain = Number((url.searchParams.get('chain') ?? '').replace(/^eq\./, ''));
            return Response.json(
              chain === LASNA_CHAIN_ID
                ? { block_number: 200, block_hash: staleHash }
                : { block_number: 200, block_hash: canonicalHash },
            );
          }
          return Response.json([]);
        },
      },
    });

    const lasna = {
      getBlockNumber: vi.fn(async () => 230n),
      getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({
        timestamp: 1_700_000_000n + blockNumber,
        hash: canonicalHash,
      })),
      getLogs: vi.fn(async () => []),
    } as unknown as PublicClient;

    const unichain = {
      getBlockNumber: vi.fn(async () => 220n),
      getBlock: vi.fn(async ({ blockNumber }: { blockNumber: bigint }) => ({
        timestamp: 1_700_000_000n + blockNumber,
        hash: canonicalHash,
      })),
      getLogs: vi.fn(async () => []),
    } as unknown as PublicClient;

    const indexer = new WorkflowV2Indexer(
      db,
      { lasna, unichain },
      { lasna: DEPLOYMENT.lasna, unichain: DEPLOYMENT.unichain },
      silentLogger,
    );

    await indexer.syncOnce();

    expect(rewinds).toMatchObject([
      { p_chain: LASNA_CHAIN_ID, p_expected_block: 200, p_expected_hash: staleHash },
    ]);
  });

  it('decodes origin_chain and trigger when indexing Published marketplace listings', async () => {
    const owner = addr(20);
    const agent = addr(21);
    const workflow = hash('9');
    const program = encodeWorkflowV2(
      createWorkflowV2Recipe(
        'buy-the-dip',
        {
          intervalSeconds: '3600',
          dipPercent: '5',
          buyUsdc: '10',
          slippagePercent: '1',
        },
        { chain: BASE_SEPOLIA_CHAIN_ID, originChain: UNICHAIN_SEPOLIA_CHAIN_ID },
      ),
    );
    const programHash = keccak256(program);
    const { db, upserts } = createFakeDb({
      cursors: {
        [LASNA_CHAIN_ID]: 100,
        [UNICHAIN_SEPOLIA_CHAIN_ID]: 250,
        [BASE_SEPOLIA_CHAIN_ID]: 350,
      },
    });
    const lasna = makeClient(130n, (call) => {
      if (call.address === LASNA_FACTORY) {
        return [
          {
            eventName: 'Published',
            address: LASNA_FACTORY,
            blockNumber: 105n,
            logIndex: 0,
            args: {
              listing: 7n,
              owner,
              agent,
              workflow,
              programHash,
              chain: BASE_SEPOLIA_CHAIN_ID,
              title: 'Dip buyer',
              description: 'Buys WETH on Base when Unichain dips',
            },
          },
        ];
      }
      return [];
    });
    (lasna.client as unknown as { readContract: ReturnType<typeof vi.fn> }).readContract = vi.fn(
      async () => program,
    );

    const indexer = new WorkflowV2Indexer(
      db,
      {
        lasna: lasna.client,
        unichain: makeClient(250n, () => []).client,
        base: makeClient(350n, () => []).client,
      },
      DEPLOYMENT,
      silentLogger,
    );

    await indexer.syncOnce();

    const listingRows = upserts
      .filter((item) => item.table === 'workflow_v2_market_listings')
      .flatMap((item) => item.rows as Array<Record<string, unknown>>);
    expect(listingRows).toHaveLength(1);
    expect(listingRows[0]).toMatchObject({
      id: '7',
      chain: BASE_SEPOLIA_CHAIN_ID,
      origin_chain: UNICHAIN_SEPOLIA_CHAIN_ID,
      trigger: 1,
      title: 'Dip buyer',
    });
  });

  it('journals AgentRebound with the batch that advances the cursor', async () => {
    const vault = addr(55);
    const oldAgent = addr(56);
    const nextAgent = addr(57);
    const { db, upserts } = createFakeDb({
      cursors: {
        [LASNA_CHAIN_ID]: 100,
        [UNICHAIN_SEPOLIA_CHAIN_ID]: 205,
        [BASE_SEPOLIA_CHAIN_ID]: 350,
      },
      accounts: {
        [UNICHAIN_SEPOLIA_CHAIN_ID]: [vault],
      },
    });
    const unichain = makeClient(250n, (call) => {
      if (Array.isArray(call.address) && call.address.includes(vault)) {
        return [
          {
            eventName: 'AgentRebound',
            address: vault,
            blockNumber: 206n,
            logIndex: 0,
            transactionHash: hash('e'),
            args: {
              previousAgent: oldAgent,
              nextAgent,
            },
          },
        ];
      }
      return [];
    });

    const indexer = new WorkflowV2Indexer(
      db,
      {
        lasna: makeClient(100n, () => []).client,
        unichain: unichain.client,
        base: makeClient(350n, () => []).client,
      },
      DEPLOYMENT,
      silentLogger,
    );

    await indexer.syncOnce();

    expect(upserts.find((record) => record.table === 'workflow_v2_agent_rebounds')?.rows).toEqual([
      { vault, previous_agent: oldAgent, next_agent: nextAgent, block_number: 206, log_index: 0 },
    ]);
    expect(upserts.filter((item) => item.table === 'workflow_v2_outcomes')).toHaveLength(0);
  });
});
