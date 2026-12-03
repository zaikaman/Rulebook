import {
  automationChainFor,
  workflowQueueActivityPageSchema,
  type FundsChainId,
  type NetworkMode,
} from '@rulebook/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import type { Address, Hex } from 'viem';

import { withNetworkQuery } from '@/lib/networkMode';
import { indexerJson, IndexerUnavailable } from '@/lib/indexer';
import { appRoutes } from '@/lib/routes';
import {
  Badge,
  Button,
  ExternalLink,
  Pagination,
  Panel,
  PanelBody,
  PanelHeader,
  PanelHeading,
} from '@/ui';
import { v2Explorer } from './chainV2';

export function WorkflowQueueActivity({
  owner,
  mode,
  workflow,
  chain,
}: {
  readonly owner: Address;
  readonly mode: NetworkMode;
  readonly workflow?: Hex;
  readonly chain?: FundsChainId;
}) {
  const [after, setAfter] = useState<string | null>(null);
  const queue = useQuery({
    queryKey: ['workflow-v2', 'queue-activity', mode, owner, workflow, chain, after],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ network: mode, owner });
      if (workflow) params.set('workflow', workflow);
      if (chain) params.set('chain', String(chain));
      if (after) params.set('after', after);
      const { response, body } = await indexerJson(`/v3/activity/queue?${params}`, { signal });
      if (!response.ok) throw new Error('Sweep queue activity could not be loaded.');
      return workflowQueueActivityPageSchema.parse(body);
    },
    refetchInterval: after ? false : 12_000,
    retry: false,
  });
  if (queue.error instanceof IndexerUnavailable) {
    return <p role="status">Sweep queue history is unavailable while the indexer is offline.</p>;
  }
  const events = queue.data?.events ?? [];
  if (!queue.isError && !events.length && !after) return null;

  return (
    <Panel role="region" aria-labelledby="sweep-queue-activity">
      <PanelHeader>
        <PanelHeading title="Sweep queue activity" titleId="sweep-queue-activity" />
      </PanelHeader>
      <PanelBody>
        {queue.isError ? (
          <div role="status" className="flex flex-wrap items-center gap-2">
            <p>{queue.error.message}</p>
            <Button onClick={() => void queue.refetch()}>Try again</Button>
          </div>
        ) : queue.isPending ? (
          <p role="status">Loading sweep queue activity…</p>
        ) : events.length ? (
          <ul className="grid gap-4">
            {events.map((event) => {
              const reactive = v2Explorer(automationChainFor(mode), event.transaction);
              const origin =
                event.origin && v2Explorer(event.origin.chain, event.origin.transaction);
              const detail = `${appRoutes.workflows}/${event.workflowId}${event.settlementChain ? `?chain=${event.settlementChain}` : ''}`;
              return (
                <li key={`${event.transaction}:${event.logIndex}`} className="grid gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link className="app-link" to={withNetworkQuery(detail, mode)}>
                      {event.title || 'Open workflow'}
                    </Link>
                    <Badge tone={event.kind === 'dropped' ? 'danger' : 'paused'}>
                      {event.kind === 'dropped'
                        ? 'Queue full · no retry scheduled'
                        : 'Queued for budget'}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {reactive && <ExternalLink href={reactive}>Reactive transaction</ExternalLink>}
                    {origin && <ExternalLink href={origin}>Origin payment</ExternalLink>}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>No queue events on this page.</p>
        )}
        <Pagination
          label="Sweep queue pages"
          previous={queue.data?.previousCursor}
          next={queue.data?.nextCursor}
          firstPage={Boolean(after && queue.isSuccess && !events.length)}
          busy={queue.isFetching}
          onPage={setAfter}
        />
      </PanelBody>
    </Panel>
  );
}
