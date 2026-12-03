import { workflowV2RecentRunsResponseSchema, type NetworkMode } from '@rulebook/shared';
import { queryOptions } from '@tanstack/react-query';

import { indexerJson, IndexerUnavailable } from '@/lib/indexer';
import { bundledRunProofs, type RunProof } from './runProof';

export function recentVerifiedRunsQuery(mode: NetworkMode, limit = 6, enabled = true) {
  return queryOptions({
    queryKey: ['workflow-v2', 'recent-runs', mode, limit],
    enabled,
    queryFn: async ({ signal }): Promise<RunProof[]> => {
      try {
        const { response, body } = await indexerJson(
          `/v3/runs/recent?network=${mode}&limit=${limit}`,
          {
            signal,
          },
        );
        if (!response.ok) throw new Error('Could not load recent verified runs.');
        return workflowV2RecentRunsResponseSchema.parse(body).runs;
      } catch (error) {
        if (!(error instanceof IndexerUnavailable)) throw error;
        return bundledRunProofs(mode).slice(0, limit);
      }
    },
    staleTime: 30_000,
    retry: false,
  });
}
