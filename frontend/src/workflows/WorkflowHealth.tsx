import {
  automationChainFor,
  workflowAgentV2Abi,
  workflowHealthKey,
  workflowPaymentQueueLimit,
} from '@rulebook/shared';
import { useQuery } from '@tanstack/react-query';
import type { Address } from 'viem';
import { Link } from 'react-router';

import { useNetworkMode } from '@/lib/networkMode';
import { Badge, FactList, Panel, PanelBody, PanelHeader, PanelHeading } from '@/ui';
import { workflowClient } from './chainV2';
import { runProofPath } from './runProof';
import {
  shortRun,
  useWorkflowHealth,
  workflowHealthHref,
  workflowRunStatusLabels,
  type WorkflowHealthItem,
} from './health';

export function WorkflowHealthPanel({
  item,
  owner,
  paymentWorkflow,
  readOnly = false,
}: {
  readonly item: WorkflowHealthItem & { readonly agent: Address };
  readonly owner?: Address;
  readonly paymentWorkflow: boolean;
  readonly readOnly?: boolean;
}) {
  const { mode } = useNetworkMode();
  const { rows, pending, runsUnavailable, creditsUnavailable } = useWorkflowHealth(owner, [item]);
  const queue = useQuery({
    queryKey: ['workflow-v2', 'pending-runs', mode, item.agent, item.id],
    enabled: paymentWorkflow,
    queryFn: () =>
      workflowClient(automationChainFor(mode)).readContract({
        address: item.agent,
        abi: workflowAgentV2Abi,
        functionName: 'pendingRuns',
        args: [item.id],
      }),
    refetchInterval: 12_000,
    retry: 1,
  });
  const view = rows.get(workflowHealthKey(item.chain, item.id));
  if (!view) return null;
  const href = workflowHealthHref(view.health, item.id, view.lastRun?.id, view.chain, mode);
  const readOnlySafeFix =
    view.health.fix === 'run' || view.health.fix === 'activity' || view.health.fix === 'account';
  const showFix = Boolean(href && view.health.fixLabel && (!readOnly || readOnlySafeFix));
  const facts = [
    ...(paymentWorkflow
      ? [
          {
            term: 'Sweep queue',
            value: queue.isError
              ? 'Live queue count unavailable'
              : queue.data === undefined
                ? 'Checking the live queue…'
                : `${queue.data} ${queue.data === 1n ? 'payment' : 'payments'} waiting for budget · limit ${workflowPaymentQueueLimit}`,
          },
        ]
      : []),
    {
      term: 'Last successful run',
      value: view.lastSuccess ? (
        <Link
          className="app-link"
          to={runProofPath(view.lastSuccess.id, mode, {
            agent: item.agent,
            chain: item.chain,
            dispatch: view.lastSuccess.lasnaTransaction,
            settlement: view.lastSuccess.destinationTransaction ?? undefined,
          })}
        >
          {shortRun(view.lastSuccess.id)}
        </Link>
      ) : runsUnavailable ? (
        'Run history unavailable'
      ) : (
        'No successful run yet'
      ),
    },
    ...(view.lastRun
      ? [
          {
            term: 'Latest run',
            value: (
              <>
                {workflowRunStatusLabels[view.lastRun.status]}{' '}
                <Link
                  className="app-link"
                  to={runProofPath(view.lastRun.id, mode, {
                    agent: item.agent,
                    chain: item.chain,
                    dispatch: view.lastRun.lasnaTransaction,
                    settlement: view.lastRun.destinationTransaction ?? undefined,
                  })}
                >
                  {shortRun(view.lastRun.id)}
                </Link>
              </>
            ),
          },
        ]
      : []),
  ];

  return (
    <Panel id="workflow-health" role="region" aria-labelledby="workflow-health-title">
      <PanelHeader>
        <PanelHeading
          title="Workflow health"
          description="What this workflow is doing now, and what to fix if it cannot run."
          titleId="workflow-health-title"
        />
        <Badge tone={view.health.tone}>{view.health.label}</Badge>
      </PanelHeader>
      <PanelBody>
        <p className="app-copy">{view.health.summary}</p>
        <FactList items={facts} />
        {showFix && href ? (
          <div className="flex flex-wrap items-center gap-2">
            <Link className="app-button" to={href}>
              {view.health.fixLabel}
            </Link>
          </div>
        ) : null}
        {pending ? (
          <p className="app-copy" role="status">
            Checking the latest run and credit balances…
          </p>
        ) : null}
        {runsUnavailable ? (
          <p className="app-copy" role="status">
            Run history is unavailable. The status still reflects the on-chain workflow and credit
            state.
          </p>
        ) : null}
        {creditsUnavailable ? (
          <p className="app-copy" role="status">
            Some credit balances could not be checked.
          </p>
        ) : null}
      </PanelBody>
    </Panel>
  );
}
