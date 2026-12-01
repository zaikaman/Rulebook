import { setTimeout as pause } from 'node:timers/promises';

import {
  BASE_MAINNET_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
  decodeWorkflowV2,
  isAutomationChain,
  LASNA_CHAIN_ID,
  REACTIVE_MAINNET_CHAIN_ID,
  UNICHAIN_MAINNET_CHAIN_ID,
  UNICHAIN_SEPOLIA_CHAIN_ID,
  workflowDeploymentKey,
  type WorkflowV2ChainDeployment,
  type WorkflowV2Deployment,
  type WorkflowV2MainnetDeployment,
  workflowAgentFactoryV2Abi,
  workflowAgentV2Abi,
  workflowVaultFactoryV2Abi,
  workflowVaultV2Abi,
} from '@rulebook/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FastifyBaseLogger } from 'fastify';
import {
  BaseError,
  HttpRequestError,
  keccak256,
  TimeoutError,
  type Address,
  type GetLogsReturnType,
  type PublicClient,
} from 'viem';

import { workflowConfirmationDepth } from './finality.js';

const ADDRESS_BATCH_SIZE = 50;
const ACCOUNT_PAGE_SIZE = 1000;
const IDLE_POLL_MS = 5_000;
const QUEUE_HISTORY_IDLE_POLL_MS = 60_000;

type OriginChain =
  | typeof LASNA_CHAIN_ID
  | typeof UNICHAIN_SEPOLIA_CHAIN_ID
  | typeof BASE_SEPOLIA_CHAIN_ID
  | typeof REACTIVE_MAINNET_CHAIN_ID
  | typeof UNICHAIN_MAINNET_CHAIN_ID
  | typeof BASE_MAINNET_CHAIN_ID;
export type { WorkflowV2ChainDeployment, WorkflowV2Deployment, WorkflowV2MainnetDeployment };

interface ChainSource extends WorkflowV2ChainDeployment {
  chain: OriginChain;
  client: PublicClient;
  confirmations: bigint;
}

const AGENT_FACTORY = workflowAgentFactoryV2Abi.filter(
  (item) =>
    item.type === 'event' &&
    (item.name === 'AgentCreated' || item.name === 'Published' || item.name === 'Unpublished'),
);
const VAULT_CREATED = workflowVaultFactoryV2Abi.filter(
  (item) => item.type === 'event' && item.name === 'VaultCreated',
);
const QUEUE_EVENTS = workflowAgentV2Abi.filter(
  (item) => item.type === 'event' && (item.name === 'Queued' || item.name === 'QueueDropped'),
);
const AGENT_EVENTS = [
  ...workflowAgentV2Abi.filter(
    (item) => item.type === 'event' && (item.name === 'Enabled' || item.name === 'Dispatched'),
  ),
  ...QUEUE_EVENTS,
];
const VAULT_EVENTS = workflowVaultV2Abi.filter(
  (item) => item.type === 'event' && (item.name === 'Outcome' || item.name === 'AgentRebound'),
);
const INVENTORY_EVENTS = workflowVaultV2Abi.filter(
  (item) => item.type === 'event' && item.name === 'Authorized',
);
const telegramOutcomes = new Set([1, 3, 4, 6]);

function postgresText(value: string): string {
  return value.replaceAll('\u0000', '\uFFFD');
}

function queueEvent(
  log: Pick<
    GetLogsReturnType<undefined, typeof QUEUE_EVENTS, true, bigint, bigint>[number],
    'address' | 'args' | 'eventName' | 'transactionHash' | 'blockNumber' | 'logIndex'
  >,
) {
  return {
    agent: log.address.toLowerCase(),
    workflow_id: log.args.workflow,
    run_id: log.args.runId,
    kind: log.eventName === 'Queued' ? 'queued' : 'dropped',
    transaction_hash: log.transactionHash,
    block_number: Number(log.blockNumber),
    log_index: log.logIndex,
  };
}

function defaultMaxRange(chain: OriginChain): bigint {
  // Keep Base requests within the default fallback provider's log range.
  if (chain === BASE_MAINNET_CHAIN_ID) return 1_000n;
  return isAutomationChain(chain) ? 500n : 2_000n;
}

function isTransientRpcFailure(error: unknown): boolean {
  const matches = (cause: unknown) => {
    if (!(cause instanceof Error)) return false;
    if (cause instanceof TimeoutError) return true;
    if (cause instanceof HttpRequestError && cause.status === undefined) return true;
    const status = 'status' in cause ? cause.status : undefined;
    return (
      (typeof status === 'number' && (status === 408 || status === 429 || status >= 500)) ||
      /\b(?:request limit reached|rate[ -]limit(?:ed|ing)?|too many requests)\b/i.test(
        cause.message,
      )
    );
  };
  return error instanceof BaseError ? error.walk(matches) !== null : matches(error);
}

function isAddressLimit(error: unknown): boolean {
  const matches = (cause: unknown) =>
    cause instanceof Error &&
    /(?:too many (?:addresses|contracts)|(?:addresses|address count)[^.\n]*limit|limit[^.\n]*(?:addresses|address count))/i.test(
      cause.message,
    );
  return error instanceof BaseError ? error.walk(matches) !== null : matches(error);
}

export class WorkflowV2Indexer {
  private stopped = false;
  private readonly abort = new AbortController();
  private readonly deployment: string;
  private readonly sources: ChainSource[];
  private readonly rangeByChain = new Map<OriginChain, bigint>();

  constructor(
    private readonly db: SupabaseClient,
    clients: {
      lasna: PublicClient;
      unichain: PublicClient;
      base?: PublicClient;
      reactiveMainnet?: PublicClient;
      unichainMainnet?: PublicClient;
      baseMainnet?: PublicClient;
    },
    config: WorkflowV2Deployment | WorkflowV2MainnetDeployment,
    private readonly logger: FastifyBaseLogger,
    private readonly stageTelegram = false,
  ) {
    if ('reactive' in config) {
      if (!clients.reactiveMainnet || !clients.unichainMainnet) {
        throw new Error('Mainnet RPC clients must be configured to index the mainnet deployment.');
      }
      this.deployment = workflowDeploymentKey(REACTIVE_MAINNET_CHAIN_ID, config.reactive.factory);
      this.sources = [
        {
          ...config.reactive,
          chain: REACTIVE_MAINNET_CHAIN_ID,
          client: clients.reactiveMainnet,
          confirmations: workflowConfirmationDepth(REACTIVE_MAINNET_CHAIN_ID),
        },
        {
          ...config.unichain,
          chain: UNICHAIN_MAINNET_CHAIN_ID,
          client: clients.unichainMainnet,
          confirmations: workflowConfirmationDepth(UNICHAIN_MAINNET_CHAIN_ID),
        },
      ];
      if (config.base && clients.baseMainnet) {
        this.sources.push({
          ...config.base,
          chain: BASE_MAINNET_CHAIN_ID,
          client: clients.baseMainnet,
          confirmations: workflowConfirmationDepth(BASE_MAINNET_CHAIN_ID),
        });
      }
      return;
    }
    this.deployment = workflowDeploymentKey(LASNA_CHAIN_ID, config.lasna.factory);
    this.sources = [
      {
        ...config.lasna,
        chain: LASNA_CHAIN_ID,
        client: clients.lasna,
        confirmations: workflowConfirmationDepth(LASNA_CHAIN_ID),
      },
      {
        ...config.unichain,
        chain: UNICHAIN_SEPOLIA_CHAIN_ID,
        client: clients.unichain,
        confirmations: workflowConfirmationDepth(UNICHAIN_SEPOLIA_CHAIN_ID),
      },
    ];
    if (config.base && clients.base) {
      this.sources.push({
        ...config.base,
        chain: BASE_SEPOLIA_CHAIN_ID,
        client: clients.base,
        confirmations: workflowConfirmationDepth(BASE_SEPOLIA_CHAIN_ID),
      });
    }
  }

  stop() {
    this.stopped = true;
    this.abort.abort();
  }

  async syncOnce(): Promise<void> {
    await Promise.all(
      this.sources.map(async (source) => {
        try {
          await this.poll(source);
        } catch (err) {
          this.logger.error(
            { err, chain: source.chain, deployment: this.deployment },
            'Workflow V2 indexing failed',
          );
        }
      }),
    );
  }

  async run() {
    await Promise.all([
      ...this.sources.map((source) => this.runSource(source)),
      ...this.sources
        .filter((source) => isAutomationChain(source.chain))
        .map((source) => this.runQueueHistory(source)),
      ...this.sources
        .filter((source) => !isAutomationChain(source.chain))
        .map((source) => this.runInventorySource(source)),
    ]);
  }

  // Read queue events before the upgrade without resetting the live Activity or Telegram cursors.
  private async runQueueHistory(source: ChainSource) {
    while (!this.stopped) {
      let waitMs = IDLE_POLL_MS;
      try {
        const result = await this.pollQueueHistory(source);
        if (result === 'advanced') continue;
        if (result === 'done') waitMs = QUEUE_HISTORY_IDLE_POLL_MS;
      } catch (err) {
        this.logger.error(
          { err, chain: source.chain, deployment: this.deployment },
          'Workflow queue history indexing failed',
        );
      }
      await pause(waitMs, undefined, { signal: this.abort.signal }).catch(() => undefined);
    }
  }

  private async pollQueueHistory(source: ChainSource) {
    const { chain, client, startBlock } = source;
    const { data, error } = await this.db
      .from('workflow_v2_cursors')
      .select('block_number,block_hash,queue_history_target,queue_history_block')
      .match({ deployment: this.deployment, chain })
      .maybeSingle();
    if (error) throw error;
    if (!data || data.queue_history_target === null) return 'done';
    const target = BigInt(data.queue_history_target);
    const cursor = BigInt(data.queue_history_block ?? startBlock - 1);
    if (cursor >= target) return 'done';
    const canonical = BigInt(data.block_number);
    if (cursor >= canonical || !data.block_hash) return 'waiting';

    const spanEnd = cursor + (this.rangeByChain.get(chain) ?? defaultMaxRange(chain));
    const limit = canonical < target ? canonical : target;
    const toBlock = spanEnd < limit ? spanEnd : limit;
    const header = await client.getBlock({ blockNumber: toBlock });
    const known = await this.knownAddresses(chain, []);
    const logs = await this.fetchKnownLogs(source, known, QUEUE_EVENTS, cursor + 1n, toBlock);
    const [end, tip] = await Promise.all([
      client.getBlock({ blockNumber: toBlock }),
      client.getBlock({ blockNumber: canonical }),
    ]);
    if (!header.hash || end.hash !== header.hash || tip.hash?.toLowerCase() !== data.block_hash)
      return 'waiting';
    const trusted = new Set<string>(known);
    const applied = await this.db.rpc('workflow_v2_apply_queue_history_batch', {
      p_deployment: this.deployment,
      p_chain: chain,
      p_canonical_block: data.block_number,
      p_canonical_hash: data.block_hash,
      p_expected_block: data.queue_history_block,
      p_block: Number(toBlock),
      p_events: logs.filter((log) => trusted.has(log.address.toLowerCase())).map(queueEvent),
    });
    if (applied.error) throw applied.error;
    return applied.data === true ? 'advanced' : 'waiting';
  }

  // Replay independently so an inventory backfill never resets the activity or alert cursors.
  private async runInventorySource(source: ChainSource) {
    while (!this.stopped) {
      try {
        if (await this.pollInventory(source)) continue;
      } catch (err) {
        this.logger.error(
          { err, chain: source.chain, deployment: this.deployment },
          'Workflow inventory indexing failed',
        );
      }
      await pause(IDLE_POLL_MS, undefined, { signal: this.abort.signal }).catch(() => undefined);
    }
  }

  private async pollInventory(source: ChainSource) {
    const { chain, client, startBlock, confirmations } = source;
    const scope = { deployment: this.deployment, chain };
    const [inventory, settlement] = await Promise.all([
      this.db
        .from('workflow_v2_inventory_cursors')
        .select('block_number,block_hash')
        .match(scope)
        .maybeSingle(),
      this.db.from('workflow_v2_cursors').select('block_number').match(scope).maybeSingle(),
    ]);
    if (inventory.error) throw inventory.error;
    if (settlement.error) throw settlement.error;
    if (!settlement.data) return false;

    const floor = BigInt(startBlock) - 1n;
    const cursor = inventory.data ? BigInt(inventory.data.block_number) : floor;
    const expectedHash = inventory.data?.block_hash ?? null;
    const batchScope = {
      p_deployment: this.deployment,
      p_chain: chain,
      p_expected_block: inventory.data?.block_number ?? null,
      p_expected_hash: expectedHash,
    };
    if (expectedHash) {
      const { hash } = await client.getBlock({ blockNumber: cursor });
      if (hash !== expectedHash) {
        const candidate = cursor - confirmations * 2n;
        const rewindTo = candidate > floor ? candidate : floor;
        const { error } = await this.db.rpc('workflow_v2_apply_inventory_batch', {
          ...batchScope,
          p_block: Number(rewindTo),
          p_hash: null,
          p_events: null,
        });
        if (error) throw error;
        return false;
      }
    }

    // The settlement cursor advances only after it has discovered the Vaults in this range.
    const head = BigInt(settlement.data.block_number);
    if (cursor >= head) return false;
    const end = cursor + (this.rangeByChain.get(chain) ?? defaultMaxRange(chain));
    const toBlock = end < head ? end : head;
    const { hash } = await client.getBlock({ blockNumber: toBlock });
    if (!hash) throw new Error('Workflow inventory block is not available.');
    const known = await this.knownAddresses(chain, []);
    const logs = await this.fetchKnownLogs(source, known, INVENTORY_EVENTS, cursor + 1n, toBlock);
    const [latest, previous] = await Promise.all([
      client.getBlock({ blockNumber: toBlock }),
      expectedHash ? client.getBlock({ blockNumber: cursor }) : null,
    ]);
    if (latest.hash !== hash || (previous && previous.hash !== expectedHash)) return false;
    const { data, error } = await this.db.rpc('workflow_v2_apply_inventory_batch', {
      ...batchScope,
      p_block: Number(toBlock),
      p_hash: hash,
      p_events: logs.map((log) => ({
        vault: log.address.toLowerCase(),
        workflow_id: log.args.workflow.toLowerCase(),
        epoch: log.args.epoch.toString(),
        block_number: Number(log.blockNumber),
        log_index: log.logIndex,
      })),
    });
    if (error) throw error;
    return data === true && toBlock < head;
  }

  private async runSource(source: ChainSource) {
    while (!this.stopped) {
      let caughtUp = true;
      try {
        ({ caughtUp } = await this.poll(source));
      } catch (err) {
        this.logger.error(
          { err, chain: source.chain, deployment: this.deployment },
          'Workflow V2 indexing failed',
        );
      }
      if (!this.stopped && caughtUp) {
        await pause(IDLE_POLL_MS, undefined, { signal: this.abort.signal }).catch(() => undefined);
      }
    }
  }

  private async rewindAfterReorg(
    source: ChainSource,
    previousBlock: bigint,
    expectedHash: string,
  ): Promise<void> {
    const floor = BigInt(source.startBlock) - 1n;
    const candidate = previousBlock - source.confirmations * 2n;
    const rewindTo = candidate > floor ? candidate : floor;
    const { error } = await this.db.rpc('workflow_v2_rewind', {
      p_deployment: this.deployment,
      p_chain: source.chain,
      p_expected_block: Number(previousBlock),
      p_expected_hash: expectedHash,
      p_block: Number(rewindTo),
      p_floor: Number(floor),
    });
    if (error) throw error;
  }

  private async poll(source: ChainSource): Promise<{ caughtUp: boolean }> {
    const { chain, client, confirmations, factory, startBlock } = source;
    const scope = { deployment: this.deployment, chain };
    const { data, error } = await this.db
      .from('workflow_v2_cursors')
      .select('block_number,block_hash')
      .match(scope)
      .maybeSingle();
    if (error) throw error;

    const cursorBlock =
      data?.block_number !== undefined && data?.block_number !== null
        ? BigInt(data.block_number)
        : undefined;
    if (cursorBlock !== undefined && data?.block_hash && typeof client.getBlock === 'function') {
      const currentBlock = await client.getBlock({ blockNumber: cursorBlock });
      if (
        currentBlock?.hash &&
        currentBlock.hash.toLowerCase() !== String(data.block_hash).toLowerCase()
      ) {
        this.logger.warn(
          {
            chain,
            deployment: this.deployment,
            blockNumber: Number(cursorBlock),
            expectedHash: data.block_hash,
            actualHash: currentBlock.hash,
          },
          'Workflow V2 reorg detected; rewinding cursor',
        );
        await this.rewindAfterReorg(source, cursorBlock, String(data.block_hash));
        return { caughtUp: false };
      }
    }

    const fromBlock = (cursorBlock ?? BigInt(startBlock - 1)) + 1n;
    const head = (await client.getBlockNumber({ cacheTime: 0 })) - confirmations;
    if (fromBlock > head) return { caughtUp: true };

    const maxSpan = this.rangeByChain.get(chain) ?? defaultMaxRange(chain);
    const initialToBlock = fromBlock + maxSpan - 1n < head ? fromBlock + maxSpan - 1n : head;
    const lasna = isAutomationChain(chain);

    const { toBlock, created, block } = await this.fetchFactoryLogsAdaptive(
      source,
      factory,
      lasna ? AGENT_FACTORY : VAULT_CREATED,
      fromBlock,
      initialToBlock,
    );

    const accounts: Array<{
      deployment: string;
      chain: OriginChain;
      address: Address;
      owner: string;
      agent: string;
      created_block: number;
    }> = [];
    const listings = [];
    const unpublished = [];
    const rebinds = [];
    created.sort(
      (first, second) =>
        Number(first.blockNumber - second.blockNumber) || first.logIndex - second.logIndex,
    );
    for (const log of created) {
      if (log.eventName === 'AgentCreated' || log.eventName === 'VaultCreated') {
        accounts.push({
          ...scope,
          address: (log.eventName === 'AgentCreated'
            ? log.args.agent
            : log.args.vault
          ).toLowerCase() as Address,
          owner: log.args.owner.toLowerCase(),
          agent: log.args.agent.toLowerCase(),
          created_block: Number(log.blockNumber),
        });
      } else if (log.eventName === 'Published') {
        const a = log.args;
        const program = await client.readContract({
          address: a.agent,
          abi: workflowAgentV2Abi,
          functionName: 'programs',
          args: [a.programHash],
        });
        if (keccak256(program) !== a.programHash)
          throw new Error('V2 listing program hash mismatch.');
        const decoded = decodeWorkflowV2(program);
        listings.push({
          deployment: this.deployment,
          chain: a.chain,
          origin_chain: decoded.originChain,
          trigger: decoded.trigger,
          id: a.listing.toString(),
          owner: a.owner.toLowerCase(),
          agent: a.agent.toLowerCase(),
          workflow_id: a.workflow,
          program_hash: a.programHash,
          program,
          title: postgresText(a.title),
          description: postgresText(a.description),
          visible: true,
          block_number: Number(log.blockNumber),
          log_index: log.logIndex,
        });
      } else if (log.eventName === 'Unpublished') {
        unpublished.push({
          id: log.args.listing.toString(),
          block_number: Number(log.blockNumber),
        });
      }
    }
    const known = await this.knownAddresses(
      chain,
      accounts.map((row) => row.address),
    );
    const rawEvents = await this.fetchKnownLogs(
      source,
      known,
      lasna ? AGENT_EVENTS : VAULT_EVENTS,
      fromBlock,
      toBlock,
    );
    const events = rawEvents.sort(
      (first, second) =>
        Number(first.blockNumber - second.blockNumber) || first.logIndex - second.logIndex,
    );
    const trusted = new Set<string>(known);
    const activations = [];
    const runs = [];
    const outcomes = [];
    const queueEvents = [];
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const blockHeaders = new Map<bigint, { time: number; hash: string | null }>();
    if (block) {
      blockHeaders.set(toBlock, {
        time: Number(block.timestamp) * 1000,
        hash: block.hash?.toLowerCase() ?? null,
      });
    }
    async function headerAt(blockNumber: bigint) {
      const cached = blockHeaders.get(blockNumber);
      if (cached !== undefined) return cached;
      const block = await client.getBlock({ blockNumber });
      const entry = {
        time: Number(block.timestamp) * 1000,
        hash: typeof block.hash === 'string' ? block.hash.toLowerCase() : null,
      };
      blockHeaders.set(blockNumber, entry);
      return entry;
    }
    async function timeAt(blockNumber: bigint) {
      return (await headerAt(blockNumber)).time;
    }
    // A backfill range entirely outside the delivery window needs no per-event header reads.
    const stageTelegram =
      this.stageTelegram &&
      events.some(
        (log) =>
          log.eventName === 'Outcome' &&
          telegramOutcomes.has(log.args.status) &&
          trusted.has(log.address.toLowerCase()),
      ) &&
      (await timeAt(toBlock)) > cutoff;
    for (const log of events) {
      const address = log.address.toLowerCase();
      if (!trusted.has(address)) continue;
      if (log.eventName === 'AgentRebound') {
        rebinds.push({
          vault: address,
          block_number: Number(log.blockNumber),
          log_index: log.logIndex,
          previous_agent: log.args.previousAgent.toLowerCase(),
          next_agent: log.args.nextAgent.toLowerCase(),
        });
        continue;
      }
      if (log.eventName === 'Queued' || log.eventName === 'QueueDropped') {
        queueEvents.push(queueEvent(log));
        continue;
      }
      const row = {
        deployment: this.deployment,
        workflow_id: log.args.workflow,
        epoch: log.args.epoch.toString(),
      };
      if (log.eventName === 'Enabled') {
        activations.push({
          ...row,
          chain: log.args.chain,
          agent: address,
          program_hash: log.args.programHash,
          title: postgresText(log.args.title),
          source_block: Number(log.blockNumber),
        });
      } else if (log.eventName === 'Dispatched') {
        const a = log.args;
        runs.push({
          ...row,
          chain: a.chain,
          id: a.runId,
          agent: address,
          program_hash: a.programHash,
          origin_chain: a.originChain,
          origin_transaction: a.originTransaction,
          origin_log_index: a.originLogIndex.toString(),
          lasna_transaction: log.transactionHash,
          lasna_block: Number(log.blockNumber),
          expires_at: Number(a.expiresAt),
        });
      } else {
        const blockTime =
          stageTelegram && telegramOutcomes.has(log.args.status)
            ? await timeAt(log.blockNumber)
            : 0;
        outcomes.push({
          ...row,
          chain,
          vault: address,
          run_id: log.args.runId,
          transaction_hash: log.transactionHash,
          block_number: Number(log.blockNumber),
          log_index: log.logIndex,
          status: log.args.status,
          path: log.args.path === 255 ? null : log.args.path,
          reason: log.args.reason,
          ...(blockTime > cutoff ? { telegram_block_time: new Date(blockTime).toISOString() } : {}),
        });
      }
    }
    const cursorHeader = typeof client.getBlock === 'function' ? await headerAt(toBlock) : null;
    const cursorHash = cursorHeader?.hash ?? null;
    if (typeof client.getBlock === 'function') {
      const [latest, previous] = await Promise.all([
        client.getBlock({ blockNumber: toBlock }),
        cursorBlock !== undefined && data?.block_hash
          ? client.getBlock({ blockNumber: cursorBlock })
          : null,
      ]);
      if (
        (latest.hash?.toLowerCase() ?? null) !== cursorHash ||
        (previous && previous.hash?.toLowerCase() !== String(data?.block_hash).toLowerCase())
      ) {
        return { caughtUp: true };
      }
    }
    const applied = await this.db.rpc('workflow_v2_apply_indexer_batch', {
      p_deployment: this.deployment,
      p_chain: chain,
      p_expected_block: data?.block_number ?? null,
      p_expected_hash: data?.block_hash ?? null,
      p_block: Number(toBlock),
      p_hash: cursorHash,
      p_time: this.stageTelegram && cursorHeader ? new Date(cursorHeader.time).toISOString() : null,
      p_events: {
        accounts,
        listings,
        unpublished,
        rebinds,
        activations,
        runs,
        outcomes,
        queue_events: queueEvents,
      },
    });
    if (applied.error) throw applied.error;
    return { caughtUp: applied.data !== true || toBlock >= head };
  }

  private async fetchFactoryLogsAdaptive(
    source: ChainSource,
    factory: Address,
    events: typeof AGENT_FACTORY | typeof VAULT_CREATED,
    fromBlock: bigint,
    initialToBlock: bigint,
  ) {
    let toBlock = initialToBlock;
    while (true) {
      const block =
        typeof source.client.getBlock === 'function'
          ? await source.client.getBlock({ blockNumber: toBlock })
          : null;
      try {
        const created = await source.client.getLogs({
          address: factory,
          events,
          fromBlock,
          toBlock,
          strict: true,
        });
        return { toBlock, created, block };
      } catch (err) {
        if (isTransientRpcFailure(err) || toBlock <= fromBlock) throw err;
        const half = (toBlock - fromBlock + 1n) / 2n;
        const nextSpan = half > 0n ? half : 1n;
        toBlock = fromBlock + nextSpan - 1n;
        this.rangeByChain.set(source.chain, nextSpan);
      }
    }
  }

  private async fetchKnownLogs<
    Events extends
      typeof AGENT_EVENTS | typeof QUEUE_EVENTS | typeof VAULT_EVENTS | typeof INVENTORY_EVENTS,
  >(
    source: ChainSource,
    known: readonly Address[],
    events: Events,
    fromBlock: bigint,
    toBlock: bigint,
  ) {
    const readLogs = (addresses: Address[], startBlock: bigint, endBlock: bigint) =>
      source.client.getLogs({
        address: addresses,
        events,
        fromBlock: startBlock,
        toBlock: endBlock,
        strict: true,
      });
    type KnownLogs = Awaited<ReturnType<typeof readLogs>>;

    const fetchChunk = async (
      addresses: readonly Address[],
      startBlock: bigint,
      endBlock: bigint,
    ): Promise<KnownLogs> => {
      if (addresses.length === 0) return [];
      try {
        return await readLogs([...addresses], startBlock, endBlock);
      } catch (err) {
        if (isTransientRpcFailure(err)) throw err;
        if (addresses.length > 1 && (endBlock === startBlock || isAddressLimit(err))) {
          const mid = Math.ceil(addresses.length / 2);
          const left = await fetchChunk(addresses.slice(0, mid), startBlock, endBlock);
          const right = await fetchChunk(addresses.slice(mid), startBlock, endBlock);
          return [...left, ...right] as KnownLogs;
        }
        if (endBlock > startBlock) {
          const mid = startBlock + (endBlock - startBlock) / 2n;
          const reduced = mid - startBlock + 1n;
          const current = this.rangeByChain.get(source.chain) ?? defaultMaxRange(source.chain);
          if (reduced < current) this.rangeByChain.set(source.chain, reduced);
          const left = await fetchChunk(addresses, startBlock, mid);
          const right = await fetchChunk(addresses, mid + 1n, endBlock);
          return [...left, ...right] as KnownLogs;
        }
        throw err;
      }
    };

    const collected: KnownLogs[number][] = [];
    for (let start = 0; start < known.length; start += ADDRESS_BATCH_SIZE) {
      const batch = await fetchChunk(
        known.slice(start, start + ADDRESS_BATCH_SIZE),
        fromBlock,
        toBlock,
      );
      collected.push(...batch);
    }
    return collected;
  }

  private async knownAddresses(chain: OriginChain, extraAddresses: readonly Address[]) {
    const known = new Set<Address>(
      extraAddresses.map((address) => address.toLowerCase() as Address),
    );
    for (let offset = 0; ; offset += ACCOUNT_PAGE_SIZE) {
      const { data, error } = await this.db
        .from('workflow_v2_accounts')
        .select('address')
        .match({ deployment: this.deployment, chain })
        .order('address', { ascending: true })
        .range(offset, offset + ACCOUNT_PAGE_SIZE - 1);
      if (error) throw error;
      for (const row of data ?? []) {
        known.add(String(row.address).toLowerCase() as Address);
      }
      if (!data || data.length < ACCOUNT_PAGE_SIZE) break;
    }
    return [...known];
  }
}
