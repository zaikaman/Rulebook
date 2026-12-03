import {
  workflowV2RunProofSchema,
  type NetworkMode,
  type WorkflowV2RunProof,
} from '@rulebook/shared';
import type { Hex } from 'viem';
import { z } from 'zod';

import mainnetProofs from '../../../deployments/workflows-v2-mainnet-proofs.json';
import testnetProofs from '../../../deployments/workflows-v2-testnet-proofs.json';
import { indexerJson, IndexerUnavailable } from '@/lib/indexer';
import { withNetworkQuery } from '@/lib/networkMode';
import { appRoutes } from '@/lib/routes';
import { readProofFromChain, type ProofRpcContext } from './proofRpcFallback';

const proofRecords = z.array(workflowV2RunProofSchema.extend({ fromFallback: z.literal(true) }));

export type RunProof = WorkflowV2RunProof &
  Pick<ProofRpcContext, 'agent'> & { fromFallback?: true };

export function bundledRunProofs(mode: NetworkMode) {
  const { runs } = mode === 'mainnet' ? mainnetProofs : testnetProofs;
  return proofRecords.parse(runs.map((run) => ({ ...run, fromFallback: true })));
}

export function runProofPath(id: Hex, mode: NetworkMode, context: ProofRpcContext = {}) {
  const { dispatch, settlement, agent, vault, chain } = context;
  const params = new URLSearchParams();
  if (dispatch) params.set('dispatch', dispatch);
  if (settlement) params.set('settlement', settlement);
  if (agent) params.set('agent', agent);
  if (vault) params.set('vault', vault);
  if (chain) params.set('chain', String(chain));
  return withNetworkQuery(`${appRoutes.runs}/${id}?${params}`, mode, true);
}

export async function readRunProof(
  id: Hex,
  mode: NetworkMode,
  context: ProofRpcContext,
  signal: AbortSignal,
): Promise<RunProof | null> {
  try {
    const { response, body } = await indexerJson(`/v3/runs/${id}?network=${mode}`, { signal });
    if (response.ok) return workflowV2RunProofSchema.parse(body);
    if (response.status !== 404) throw new Error('Could not load this workflow proof.');
  } catch (error) {
    if (!(error instanceof IndexerUnavailable)) throw error;
  }
  signal.throwIfAborted();
  const bundled = bundledRunProofs(mode).find(
    (run) => run.id === id || run.lasnaTransaction === id || run.destinationTransaction === id,
  );
  return bundled ?? readProofFromChain(id, mode, context, signal);
}
