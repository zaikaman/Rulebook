import {
  addressSchema,
  automationChainFor,
  decodeWorkflowV2,
  fundsChainIdSchema,
  getChain,
  isFundsChain,
  workflowAgentFactoryV2Abi,
  workflowAgentV2Abi,
  workflowHexSchema,
  workflowIdSchema,
  type NetworkMode,
} from '@rulebook/shared';
import { queryOptions, skipToken } from '@tanstack/react-query';
import { decodeFunctionResult, encodeFunctionData, keccak256, maxUint256 } from 'viem';
import { z } from 'zod';
import { ApiError } from '@/lib/api';
import { indexerJson, IndexerUnavailable } from '@/lib/indexer';
import { workflowClient, workflowV2DeploymentFor } from './chainV2';

export type MarketplaceTriggerFilter = 'schedule' | 'payment' | 'price' | 'transfer';
export type MarketplaceScopeFilter = 'all' | 'single' | 'cross';

export const v2ListingId = z
  .string()
  .regex(/^[1-9]\d{0,77}$/)
  .pipe(z.string().refine((id) => BigInt(id) <= maxUint256));
const listing = z.object({
  id: v2ListingId,
  title: z.string(),
  description: z.string(),
  owner: addressSchema,
  agent: addressSchema,
  workflow_id: workflowIdSchema,
  program_hash: workflowIdSchema,
  chain: fundsChainIdSchema,
  origin_chain: fundsChainIdSchema.optional(),
  trigger: z
    .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
    .nullable()
    .optional(),
  program: workflowHexSchema,
  verified_runs: z.number().int().nonnegative().default(0),
});
export type V2MarketListing = z.infer<typeof listing> & { fromFallback?: true };
export const v2MarketPage = z.object({
  listings: z.array(listing),
  nextCursor: z.string().nullable(),
});
export type V2MarketPage = {
  listings: V2MarketListing[];
  nextCursor: string | null;
  indexerOffline?: true;
};

const listingReadMessages = {
  syncing: 'The Marketplace is still syncing this listing.',
  unavailable: 'This listing is no longer public or does not exist.',
  unverified: 'The listing details could not be verified on-chain.',
  unconfigured: 'This Marketplace network is unavailable.',
};

export class ListingReadError extends Error {
  constructor(readonly kind: keyof typeof listingReadMessages) {
    super(listingReadMessages[kind]);
  }
}

function listingSource(mode: NetworkMode) {
  const deployment = workflowV2DeploymentFor(mode);
  const factory = deployment?.automationFactory;
  if (!factory) throw new ListingReadError('unconfigured');
  return { factory, client: workflowClient(automationChainFor(mode)) };
}

async function readListingReference(
  source: ReturnType<typeof listingSource>,
  id: string,
  signal: AbortSignal,
) {
  const call = { abi: workflowAgentFactoryV2Abi, functionName: 'listings' } as const;
  const { data } = await source.client.call({
    to: source.factory,
    data: encodeFunctionData({ ...call, args: [BigInt(id)] }),
    requestOptions: { signal, retryCount: 0 },
  });
  if (!data) throw new ListingReadError('unverified');
  return decodeFunctionResult({ ...call, data });
}

async function hydrateListing(
  client: ReturnType<typeof workflowClient>,
  id: string,
  mode: NetworkMode,
  [owner, agent, workflow, hash]: Awaited<ReturnType<typeof readListingReference>>,
  signal: AbortSignal,
): Promise<V2MarketListing | null> {
  const [publishedHash, chain, title] = await client.readContract({
    address: agent,
    abi: workflowAgentV2Abi,
    functionName: 'publication',
    args: [workflow],
  });
  signal.throwIfAborted();
  const program = await client.readContract({
    address: agent,
    abi: workflowAgentV2Abi,
    functionName: 'programs',
    args: [hash],
  });
  signal.throwIfAborted();
  if (keccak256(program) !== hash) return null;
  try {
    const { originChain, trigger, chain: programChain } = decodeWorkflowV2(program);
    if (!isFundsChain(programChain) || getChain(programChain).network !== mode) return null;
    if (publishedHash === hash && programChain !== chain) return null;
    return {
      ...listing.parse({
        id,
        owner,
        agent,
        // A visible listing survives later edits. Its committed program still verifies, but
        // the Agent's current title belongs to a different epoch.
        title: publishedHash === hash ? title : `Published workflow #${id}`,
        description: '',
        workflow_id: workflow,
        program_hash: hash,
        chain: programChain,
        origin_chain: originChain,
        trigger,
        program,
      }),
      fromFallback: true,
    };
  } catch {
    return null;
  }
}

export async function readMarketplaceFromChain(
  mode: NetworkMode,
  cursor: string | null,
  pageSize = 24,
  signal = new AbortController().signal,
  matches: (item: V2MarketListing) => boolean = () => true,
): Promise<V2MarketPage> {
  signal.throwIfAborted();
  const source = listingSource(mode);
  const count = await source.client.readContract({
    address: source.factory,
    abi: workflowAgentFactoryV2Abi,
    functionName: 'listingCount',
  });
  const after = v2ListingId.safeParse(cursor);
  const before = after.success ? BigInt(after.data) - 1n : count;
  let remaining = before < count ? before : count;
  const listings: V2MarketListing[] = [];
  const limit = Math.min(24, Math.max(1, pageSize));
  const batchSize = 8;
  const scanLimit = limit * 4;
  for (let scanned = 0; remaining > 0n && scanned < scanLimit && listings.length < limit;) {
    signal.throwIfAborted();
    const size = Math.min(batchSize, scanLimit - scanned, limit - listings.length);
    const ids = Array.from({ length: size }, (_, index) => remaining - BigInt(index)).filter(
      (id) => id > 0n,
    );
    const batch = await Promise.all(
      ids.map(async (value) => {
        const id = value.toString();
        const reference = await readListingReference(source, id, signal);
        return reference[4] ? hydrateListing(source.client, id, mode, reference, signal) : null;
      }),
    );
    for (const item of batch) if (item && matches(item)) listings.push(item);
    scanned += ids.length;
    remaining -= BigInt(ids.length);
  }
  return {
    listings,
    nextCursor: remaining > 0n ? (remaining + 1n).toString() : null,
    indexerOffline: true,
  };
}

export async function getV2Listing(
  id: string,
  mode: NetworkMode,
  signal: AbortSignal,
): Promise<V2MarketListing> {
  const source = listingSource(mode);
  let indexed: Awaited<ReturnType<typeof indexerJson>> | undefined;
  try {
    indexed = await indexerJson(`/v3/marketplace/${id}?network=${mode}`, { signal });
  } catch (error) {
    if (!(error instanceof IndexerUnavailable)) throw error;
  }
  if (indexed && !indexed.response.ok && indexed.response.status !== 404)
    throw new ApiError(
      'http_error',
      'The Marketplace could not load this listing.',
      null,
      indexed.response.status,
    );
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
  const reference = await readListingReference(source, id, requestSignal);
  const [owner, agent, workflow, hash, visible] = reference;
  if (!visible) throw new ListingReadError('unavailable');
  if (!indexed) {
    const item = await hydrateListing(source.client, id, mode, reference, requestSignal);
    if (!item) throw new ListingReadError('unverified');
    return item;
  }
  if (!indexed.response.ok) throw new ListingReadError('syncing');
  const parsed = listing.safeParse(indexed.body);
  if (!parsed.success) throw new ListingReadError('unverified');
  const item = parsed.data;
  if (
    item.id !== id ||
    owner.toLowerCase() !== item.owner.toLowerCase() ||
    agent.toLowerCase() !== item.agent.toLowerCase() ||
    workflow !== item.workflow_id ||
    hash !== item.program_hash ||
    keccak256(item.program) !== hash ||
    getChain(item.chain).network !== mode
  )
    throw new ListingReadError('unverified');
  return item;
}

export function v2ListingQuery(id: string | undefined, mode: NetworkMode = 'testnet') {
  return queryOptions({
    queryKey: ['workflow-v2', 'listing', mode, id],
    queryFn: id ? ({ signal }) => getV2Listing(id, mode, signal) : skipToken,
    staleTime: 0,
    retry: (failures, error) => {
      if (error instanceof ListingReadError && error.kind !== 'syncing') return false;
      if (error instanceof ApiError && error.status < 500 && error.status !== 429) return false;
      // A transient request failure during indexing still gets the remaining retry budget.
      return failures < (error instanceof ListingReadError && error.kind === 'syncing' ? 24 : 1);
    },
    // The indexer checks for newly confirmed blocks every five seconds.
    retryDelay: 5_000,
  });
}
