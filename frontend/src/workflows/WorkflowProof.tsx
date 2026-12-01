import {
  automationChainFor,
  CHAIN_CONFIGS,
  isAutomationChain,
  isFundsChain,
  networkModeForChain,
  REACTIVE_MAINNET_CHAIN_ID,
  workflowIdSchema,
  workflowV2ReconciliationSeconds,
  workflowV2RunProofSchema,
  type WorkflowV2RunProof,
} from '@rulebook/shared';
import {
  Alert02Icon,
  ArrowRight01Icon,
  ArrowUpRight01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  FlashIcon,
  InformationCircleIcon,
  Pulse01Icon,
  RefreshIcon,
  Search01Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { z } from 'zod';
import { formatEther, formatUnits, zeroHash, type Hex } from 'viem';

import { ErrorState } from '@/components/ErrorState';
import { MainnetUnavailableCallout } from '@/components/MainnetUnavailableCallout';
import { NetworkBadge } from '@/components/NetworkBadge';
import { CopyButton } from '@/components/chrome/CopyButton';
import { EmptyState } from '@/components/chrome/EmptyState';
import { PageHeading } from '@/components/chrome/PageHeading';
import { LoadingRegion, Skeleton } from '@/components/chrome/Skeleton';
import { featuredIncomeSweepRun, smallerIncomeSweepRun } from '@/lib/featuredIncomeSweep';
import { useNetworkMode, withNetworkQuery } from '@/lib/networkMode';
import { useDemoMode } from '@/lib/demoMode';
import { appRoutes } from '@/lib/routes';
import {
  Badge,
  Button,
  FactList,
  Panel,
  PanelBody,
  PanelHeader,
  PanelHeading,
  Toolbar,
} from '@/ui';
import { LatencyBar, RunProofPanel } from '@/ui';
import { v2ApiBase } from './listingV2';
import {
  computeProofLatency,
  formatBlockTimestamp,
  proofStageTelemetryQuery,
  type StageReceiptTelemetry,
} from './proofTiming';
import { recentVerifiedRunsQuery } from './recentRuns';
import { readProofPayout } from './proofPayout';

const activityRunIds = z.object({ runs: z.array(workflowV2RunProofSchema.pick({ id: true })) });

const proofGuide = [
  {
    icon: Pulse01Icon,
    title: 'Origin event',
    copy: 'The trigger that started the run, or an internal schedule when no external transaction exists.',
  },
  {
    icon: FlashIcon,
    title: 'Reactive dispatch',
    copy: 'The Agent requests a callback on the settlement network.',
  },
  {
    icon: Wallet01Icon,
    title: 'Settlement',
    copy: 'The Vault evaluates the final branch and settles the approved action.',
  },
] as const;

export function WorkflowProofLookup() {
  const { mode, isMainnet, isDeploymentConfigured } = useNetworkMode();
  const { featuredRuns, demoAvailable, isDemoMode, connectedOwner, enterDemoMode } = useDemoMode();
  const inputId = useId();
  const navigate = useNavigate();
  const [input, setInput] = useState('');
  const [invalid, setInvalid] = useState(false);
  const unavailableMainnet = isMainnet && !isDeploymentConfigured;
  const recentRuns = useQuery(
    recentVerifiedRunsQuery(mode, isMainnet ? 12 : 5, isDeploymentConfigured),
  );
  const runs = recentRuns.data ?? [];
  const runTimingQueries = useQueries({
    queries: runs.flatMap((run) => {
      const runMode = networkModeForChain(run.chain);
      const automationChain = automationChainFor(runMode);
      return [
        proofStageTelemetryQuery(run.originChain, run.originTransaction),
        proofStageTelemetryQuery(automationChain, run.lasnaTransaction),
        proofStageTelemetryQuery(run.chain, run.destinationTransaction),
      ];
    }),
  });
  const recentItems = runs.map((run, index) => {
    const runMode = networkModeForChain(run.chain);
    const automationChain = automationChainFor(runMode);
    const hasOriginTx = Boolean(run.originTransaction && run.originTransaction !== zeroHash);
    const origin = runTimingQueries[index * 3];
    const dispatch = runTimingQueries[index * 3 + 1];
    const settlement = runTimingQueries[index * 3 + 2];
    const latency = computeProofLatency({
      originTimestamp: origin?.data?.timestamp ?? null,
      decisionTimestamp: dispatch?.data?.timestamp ?? null,
      settlementTimestamp: settlement?.data?.timestamp ?? null,
      hasOriginTx,
      sameChainEndpoints: run.originChain === run.chain,
      sameChainOriginAndDecision: run.originChain === automationChain,
      hasSettlementTx: Boolean(
        run.destinationTransaction && run.destinationTransaction !== zeroHash,
      ),
      decisionShortName:
        automationChain === REACTIVE_MAINNET_CHAIN_ID ? 'Reactive Mainnet' : 'Lasna',
    });
    const latencyLoading = Boolean(
      origin?.isFetching || dispatch?.isFetching || settlement?.isFetching,
    );
    return {
      id: run.id,
      to: withNetworkQuery(`${appRoutes.runs}/${run.id}`, runMode, true),
      originChain: run.originChain,
      automationChain,
      settlementChain: run.chain,
      path: run.path,
      status: run.status,
      latencyLabel:
        latency.formattedTotal ?? (latency.clockSkewDetected ? 'Timing unavailable' : null),
      latencyLoading: latencyLoading && !latency.formattedTotal,
    };
  });

  return (
    <section className="app-page">
      <PageHeading
        title="Workflow proof"
        description="Look up a run to verify its origin, Reactive dispatch, and settlement."
      />

      {unavailableMainnet && <MainnetUnavailableCallout context="Workflow proof" />}

      <div className="rb-proof-lookup">
        <form
          className="app-panel rb-proof-lookup-form"
          onSubmit={(event) => {
            event.preventDefault();
            const id = workflowIdSchema.safeParse(input.trim());
            setInvalid(!id.success);
            if (id.success) void navigate(withNetworkQuery(`${appRoutes.runs}/${id.data}`, mode));
          }}
        >
          <header className="rb-panel-head">
            <div className="rb-proof-heading">
              <span className="rb-proof-mark" aria-hidden="true">
                <HugeiconsIcon icon={Search01Icon} size={18} strokeWidth={1.7} />
              </span>
              <div>
                <h2 className="rb-panel-title">Find a run</h2>
                <p className="rb-panel-copy">
                  Paste the run ID from Activity or a shared proof link.
                </p>
              </div>
            </div>
          </header>

          <div className="rb-panel-body">
            <label className="app-field" htmlFor={inputId}>
              Run ID
            </label>
            <div className="rb-proof-input-row">
              <div className="rb-search rb-proof-search">
                <HugeiconsIcon icon={Search01Icon} size={16} aria-hidden="true" />
                <input
                  id={inputId}
                  className="app-input font-mono"
                  placeholder="0x…"
                  value={input}
                  onChange={(event) => {
                    setInput(event.target.value);
                    setInvalid(false);
                  }}
                  autoCapitalize="off"
                  spellCheck={false}
                  aria-invalid={invalid || undefined}
                  aria-describedby={`${inputId}-hint`}
                />
              </div>
              <button type="submit" className="app-button app-button--primary">
                Open proof
                <HugeiconsIcon icon={ArrowRight01Icon} size={15} aria-hidden="true" />
              </button>
            </div>
            <p
              id={`${inputId}-hint`}
              className="rb-proof-hint"
              data-tone={invalid ? 'error' : undefined}
              role={invalid ? 'alert' : undefined}
            >
              {invalid
                ? 'Enter a run ID starting with 0x followed by 64 hexadecimal characters.'
                : 'The run ID is the full hash shown when a workflow run is indexed.'}
            </p>
          </div>
        </form>

        <aside className="app-panel rb-proof-guide" aria-labelledby="proof-guide-title">
          <header className="rb-panel-head">
            <div>
              <h2 id="proof-guide-title" className="rb-panel-title">
                What the proof shows
              </h2>
              <p className="rb-panel-copy">
                A completed run leaves three records, each linked to the chain where it happened.
              </p>
            </div>
          </header>
          <ol className="rb-proof-guide-list">
            {proofGuide.map(({ icon, title, copy }, index) => (
              <li className="rb-proof-guide-item" key={title}>
                <span className="rb-proof-guide-index" aria-hidden="true">
                  {index + 1}
                </span>
                <div className="rb-proof-guide-copy">
                  <p className="rb-proof-guide-title">
                    <HugeiconsIcon icon={icon} size={14} aria-hidden="true" />
                    {title}
                  </p>
                  <p>{copy}</p>
                </div>
              </li>
            ))}
          </ol>
          <footer className="rb-proof-guide-foot">
            <HugeiconsIcon icon={InformationCircleIcon} size={15} aria-hidden="true" />
            <p>No wallet connection is needed to inspect a proof.</p>
          </footer>
        </aside>
      </div>

      {!isMainnet && featuredRuns.length > 0 && (
        <Panel aria-labelledby="featured-proofs-title">
          <PanelHeader>
            <PanelHeading
              title="Featured live proofs"
              description="Real testnet executions indexed from the demo account."
              titleId="featured-proofs-title"
            />
            {demoAvailable && !isDemoMode && !connectedOwner && (
              <Button
                onClick={() => {
                  enterDemoMode();
                  void navigate(withNetworkQuery(appRoutes.workflows, 'testnet'));
                }}
              >
                Inspect demo account
              </Button>
            )}
          </PanelHeader>
          <PanelBody>
            <ul className="grid gap-3">
              {featuredRuns.map((run) => {
                const tone =
                  run.status === 'confirmed'
                    ? 'active'
                    : run.status === 'failed'
                      ? 'danger'
                      : run.status === 'pending' || run.status === 'in grace period'
                        ? 'paused'
                        : undefined;
                return (
                  <li
                    key={`${run.chain}:${run.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3.5"
                    style={{
                      borderColor: 'var(--rb-border)',
                      background: 'var(--rb-surface-inset)',
                    }}
                  >
                    <div className="grid min-w-0 gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-semibold">{run.title}</strong>
                        <NetworkBadge chainId={run.chain} />
                        <Badge tone={tone}>{run.status}</Badge>
                        {run.path !== null && <Badge plain>Path {run.path + 1}</Badge>}
                      </div>
                      <code
                        className="truncate font-mono text-xs"
                        style={{ color: 'var(--rb-ink-muted)' }}
                      >
                        {run.id}
                      </code>
                    </div>
                    <Link
                      className="app-button"
                      to={withNetworkQuery(`${appRoutes.runs}/${run.id}`, mode)}
                    >
                      Open proof
                      <HugeiconsIcon icon={ArrowRight01Icon} size={14} aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </PanelBody>
        </Panel>
      )}

      {isDeploymentConfigured && (
        <RunProofPanel
          title="Recent verified runs"
          description={
            isMainnet
              ? 'Open a published Mainnet run to inspect its origin, decision, settlement, and block-level timing.'
              : 'Open a settled run from the public testnet demo account to inspect its origin, decision, settlement, and block-level timing.'
          }
          badgeLabel="No wallet required"
          items={recentItems}
          loading={recentRuns.isPending}
          error={recentRuns.isError ? 'Recent verified runs could not be loaded.' : null}
          onRetry={() => void recentRuns.refetch()}
        />
      )}
    </section>
  );
}

export function WorkflowProof() {
  const { mode, isMainnet, isDeploymentConfigured } = useNetworkMode();
  const { id: raw } = useParams();
  const id = workflowIdSchema.safeParse(raw);
  const unavailableMainnet = isMainnet && !isDeploymentConfigured;
  const proof = useQuery({
    queryKey: ['workflow-v2', 'run-proof', mode, id.data],
    enabled: id.success,
    queryFn: async ({ signal }) => {
      const response = await fetch(`${v2ApiBase}/v3/runs/${id.data}?network=${mode}`, { signal });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Could not load this workflow proof.');
      return workflowV2RunProofSchema.parse(await response.json());
    },
    refetchInterval: ({ state: { data } }) => {
      if (unavailableMainnet) return false;
      if (data === null) return 30_000;
      if (data?.status === 'pending' || data?.status === 'in grace period') return 12_000;
      // The indexer can still reconcile a delayed settlement after the run window ends.
      if (
        data?.status === 'expired' &&
        Date.now() < (data.expiresAt + workflowV2ReconciliationSeconds) * 1_000
      )
        return 12_000;
      return false;
    },
  });

  return (
    <section className="app-page">
      <PageHeading
        title="Workflow run proof"
        description="Chain records from the configured Rulebook deployment."
        aside={
          <div className="rb-action-row">
            {proof.data && proof.data.status !== 'confirmed' && (
              <button
                className="app-button"
                type="button"
                disabled={proof.isFetching}
                onClick={() => void proof.refetch()}
              >
                <HugeiconsIcon icon={RefreshIcon} size={15} aria-hidden="true" />
                {proof.isFetching ? 'Refreshing…' : 'Refresh proof'}
              </button>
            )}
            <Link className="app-button" to={withNetworkQuery(appRoutes.proof, mode)}>
              Find another run
            </Link>
          </div>
        }
      />

      {unavailableMainnet && proof.data === null ? (
        <MainnetUnavailableCallout context="Workflow proof" />
      ) : !id.success ? (
        <ErrorState message="This run ID is invalid.">
          <Link to={withNetworkQuery(appRoutes.proof, mode)} className="app-link">
            Find a run by ID
          </Link>
        </ErrorState>
      ) : proof.isPending ? (
        <LoadingRegion label="Loading workflow proof…" className="rb-proof-loading">
          <Skeleton className="rb-skeleton--proof-summary" />
          <Skeleton className="rb-skeleton--proof-row" />
          <Skeleton className="rb-skeleton--proof-row" />
          <Skeleton className="rb-skeleton--proof-row" />
        </LoadingRegion>
      ) : proof.isError ? (
        <ErrorState
          message="The workflow proof could not be loaded."
          onRetry={() => void proof.refetch()}
        />
      ) : proof.data ? (
        <ProofDetails run={proof.data} />
      ) : (
        <EmptyState
          icon={Search01Icon}
          title="Run not indexed yet"
          description="Check the run ID. If it just ran, the proof will appear after indexing."
          action={
            <button className="app-button" type="button" onClick={() => void proof.refetch()}>
              Check again
            </button>
          }
        />
      )}
    </section>
  );
}

function ProofDetails({ run }: { run: WorkflowV2RunProof }) {
  const runMode = networkModeForChain(run.chain);
  const { connectedOwner, demoOwner, demoAvailable } = useDemoMode();
  const demo = !connectedOwner && runMode === 'testnet' && demoAvailable;
  const activityOwner = connectedOwner ?? (demo ? demoOwner : undefined);
  const activityAvailable = useQuery({
    queryKey: ['workflow-v2', 'proof-activity', runMode, run.chain, run.id, activityOwner],
    enabled: Boolean(activityOwner),
    staleTime: 30_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        network: runMode,
        owner: activityOwner!,
        id: run.id,
        chain: String(run.chain),
      });
      const response = await fetch(`${v2ApiBase}/v3/activity?${params}`, { signal });
      if (!response.ok) throw new Error('Could not check Activity for this run.');
      return activityRunIds.parse(await response.json()).runs.some(({ id }) => id === run.id);
    },
  });
  const activityPath = withNetworkQuery(
    `${appRoutes.activity}?run=${run.id}&chain=${run.chain}${demo ? '&demo=1' : ''}`,
    runMode,
    true,
  );
  const proofUrl = new URL(
    withNetworkQuery(`${appRoutes.runs}/${run.id}`, runMode, true),
    window.location.origin,
  ).href;
  const provisionalExpiry =
    run.status === 'expired' && (run.outcomeUnconfirmed || !run.destinationTransaction);
  const automationChain = automationChainFor(runMode);
  const featured = runMode === 'mainnet' && run.id === featuredIncomeSweepRun;
  const steps = [
    { label: 'Origin event', chain: run.originChain, hash: run.originTransaction },
    {
      label: 'Reactive dispatch',
      chain: automationChain,
      hash: run.lasnaTransaction,
    },
    { label: 'Settlement', chain: run.chain, hash: run.destinationTransaction },
  ];
  const statusLabel = provisionalExpiry
    ? 'Settlement window elapsed'
    : run.outcomeUnconfirmed
      ? 'Awaiting Vault outcome'
      : run.status;
  const tone = statusTone(run.status, provisionalExpiry);
  const recorded = steps.filter(({ hash }) => hash && hash !== zeroHash).length;
  const telemetryQueries = useQueries({
    queries: steps.map((step) => proofStageTelemetryQuery(step.chain, step.hash)),
  });
  const payout = readProofPayout(
    run,
    telemetryQueries[2]?.data?.logs,
    telemetryQueries[0]?.data?.logs,
  );
  const hasOriginTx = Boolean(run.originTransaction && run.originTransaction !== zeroHash);
  const hasSettlementTx = Boolean(
    run.destinationTransaction && run.destinationTransaction !== zeroHash,
  );
  const decisionShortName =
    automationChain === REACTIVE_MAINNET_CHAIN_ID ? 'Reactive Mainnet' : 'Lasna';
  const settlementPending =
    !hasSettlementTx && (run.status === 'pending' || run.status === 'in grace period');
  const latency = computeProofLatency({
    originTimestamp: telemetryQueries[0]?.data?.timestamp ?? null,
    decisionTimestamp: telemetryQueries[1]?.data?.timestamp ?? null,
    settlementTimestamp: telemetryQueries[2]?.data?.timestamp ?? null,
    hasOriginTx,
    hasSettlementTx,
    sameChainEndpoints: run.originChain === run.chain,
    sameChainOriginAndDecision: run.originChain === automationChain,
    settlementPending,
    decisionShortName,
  });
  const telemetryPending = steps.some((step, index) => {
    const valid = Boolean(step.hash && step.hash !== zeroHash);
    const supported = isAutomationChain(step.chain) || isFundsChain(step.chain);
    return valid && supported && telemetryQueries[index]?.isFetching;
  });
  const totalLabel =
    latency.isComplete && latency.formattedTotal
      ? run.originChain === run.chain
        ? `${latency.totalSeconds} s between origin and settlement blocks`
        : `Total: ${latency.formattedTotal}`
      : settlementPending
        ? 'Pending settlement'
        : null;
  const totalTone =
    latency.isComplete && run.status === 'confirmed'
      ? 'active'
      : totalLabel === 'Pending settlement'
        ? 'info'
        : 'neutral';
  const latencyCaption = latency.clockSkewDetected
    ? 'Cross-chain timing unavailable because chain clocks disagree.'
    : !telemetryPending && !latency.hasAnyTiming && recorded > 0
      ? 'Block timestamps unavailable from RPC.'
      : null;

  return (
    <div className="rb-proof-layout">
      <section className="app-panel rb-proof-summary" aria-label="Run outcome">
        <header className="rb-panel-head">
          <div className="rb-proof-summary-heading">
            <span className="rb-proof-summary-icon" data-tone={tone} aria-hidden="true">
              <HugeiconsIcon icon={statusIcon(run.status)} size={18} strokeWidth={1.7} />
            </span>
            <div>
              <h2 className="rb-panel-title">Run outcome</h2>
              <p className="rb-panel-copy">
                {run.reason
                  ? 'The indexed result and its recorded reason.'
                  : 'The indexed result of this run.'}
              </p>
            </div>
          </div>
          <span className="rb-chip" data-tone={tone}>
            <span className="rb-proof-status">{statusLabel}</span>
          </span>
        </header>

        <div className="rb-panel-body">
          {run.reason && (
            <div className="rb-proof-reason">
              <HugeiconsIcon icon={InformationCircleIcon} size={15} aria-hidden="true" />
              <p>{run.reason}</p>
            </div>
          )}
          <dl className="rb-spec-facts">
            <div>
              <dt>Path</dt>
              <dd>{run.path !== null ? `Path ${run.path + 1}` : 'No action path'}</dd>
            </div>
            <div>
              <dt>Origin network</dt>
              <dd>
                {run.originChain > 0 ? (
                  <NetworkBadge chainId={run.originChain} />
                ) : (
                  'Internal schedule'
                )}
              </dd>
            </div>
            <div>
              <dt>Settlement network</dt>
              <dd>
                <NetworkBadge chainId={run.chain} />
              </dd>
            </div>
          </dl>

          {payout && (payout.incomingAmount !== undefined || payout.payouts.length > 0) && (
            <FactList
              items={[
                ...(payout.incomingAmount !== undefined
                  ? [
                      {
                        term: 'Incoming payment',
                        value: `${formatUnits(payout.incomingAmount, 6)} USDC`,
                      },
                    ]
                  : []),
                ...payout.payouts.flatMap(({ index, amount, recipient }) => [
                  {
                    term:
                      payout.payouts.length === 1 ? 'Actual payout' : `Step ${index + 1} payout`,
                    value: `${formatUnits(amount, 6)} USDC`,
                  },
                  { term: 'Recipient', value: <code className="break-all">{recipient}</code> },
                ]),
              ]}
            />
          )}

          <div className="rb-proof-identifiers">
            <div className="rb-proof-identifier">
              <span>Run ID</span>
              <div>
                <code>{run.id}</code>
                <CopyButton label="run ID" value={run.id} />
              </div>
            </div>
            <div className="rb-proof-identifier">
              <span>Program hash</span>
              <div>
                <code>{run.programHash}</code>
                <CopyButton label="program hash" value={run.programHash} />
              </div>
            </div>
          </div>
        </div>

        <footer className="rb-proof-summary-foot">
          <div className="rb-proof-share">
            <CopyButton label="proof link" value={proofUrl} />
            <span>Share proof link</span>
          </div>
          {featured && (
            <Toolbar>
              <Link
                className="app-button app-button--primary"
                to={withNetworkQuery(
                  `${appRoutes.newWorkflow}?recipe=income-sweep`,
                  'testnet',
                  true,
                )}
              >
                Try the income sweep
              </Link>
              <Link
                className="app-link"
                to={withNetworkQuery(`${appRoutes.runs}/${smallerIncomeSweepRun}`, 'testnet', true)}
              >
                See the second branch on Testnet
              </Link>
            </Toolbar>
          )}
          {activityAvailable.data && (
            <Link className="app-link" to={activityPath}>
              {demo ? 'Open in demo Activity' : 'Open run in Activity'}
              <HugeiconsIcon icon={ArrowRight01Icon} size={14} aria-hidden="true" />
            </Link>
          )}
        </footer>
      </section>

      <section className="app-panel rb-proof-trail" aria-labelledby="proof-trail-title">
        <header className="rb-panel-head">
          <div>
            <h2 id="proof-trail-title" className="rb-panel-title">
              Proof trail
            </h2>
            <p className="rb-panel-copy">
              Reactive requests a callback. The Vault evaluates the final branch and settles the
              action.
            </p>
          </div>
          <span className="rb-chip rb-chip--plain">{recorded} / 3 recorded</span>
        </header>

        <LatencyBar
          title="Cross-chain timing"
          totalLabel={totalLabel}
          totalTone={totalTone}
          loading={telemetryPending && !latency.isComplete}
          hops={latency.hops.map(({ formatted, ...hop }) => ({ ...hop, value: formatted }))}
          caption={latencyCaption}
        />

        <ol className="rb-proof-stages" aria-label="Run transactions">
          {steps.map(({ label, chain, hash }, index) => {
            const present = Boolean(hash && hash !== zeroHash);
            const role = isAutomationChain(chain) ? 'automation' : 'funds';
            const telemetry = telemetryQueries[index];
            const missing =
              label === 'Origin event'
                ? 'No external transaction recorded.'
                : 'No settlement transaction recorded.';
            return (
              <li
                className="rb-proof-stage"
                data-state={present ? 'recorded' : 'missing'}
                key={label}
              >
                <span className="rb-proof-stage-marker" data-chain-role={role} aria-hidden="true">
                  {index + 1}
                </span>
                <div className="rb-proof-stage-body">
                  <header className="rb-proof-stage-head">
                    <div className="rb-proof-stage-identity">
                      <h3 className="rb-proof-stage-title">{label}</h3>
                      {chain > 0 && <NetworkBadge chainId={chain} />}
                    </div>
                    <span className="rb-proof-stage-state">
                      {present ? 'Recorded' : 'Not recorded'}
                    </span>
                  </header>
                  {present && hash ? (
                    <>
                      <ProofTransaction chain={chain} hash={hash} telemetry={telemetry} />
                      {label === 'Origin event' && (
                        <p className="rb-proof-log">Log index {run.originLogIndex}</p>
                      )}
                    </>
                  ) : (
                    <p className="rb-proof-stage-missing">{missing}</p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        <footer className="rb-proof-trail-foot">
          <HugeiconsIcon icon={InformationCircleIcon} size={15} aria-hidden="true" />
          <p>
            Transaction execution gas and block timestamps are read from each chain&apos;s RPC.
            Network credit charges and data fees are billed separately.
          </p>
        </footer>
      </section>
    </div>
  );
}

function statusTone(
  status: WorkflowV2RunProof['status'],
  provisionalExpiry: boolean,
): 'active' | 'danger' | 'paused' | 'info' | undefined {
  if (provisionalExpiry) return 'paused';
  if (status === 'confirmed') return 'active';
  if (status === 'failed') return 'danger';
  if (status === 'expired' || status === 'skipped') return 'paused';
  if (status === 'pending' || status === 'in grace period') return 'info';
  return undefined;
}

function statusIcon(status: WorkflowV2RunProof['status']) {
  if (status === 'confirmed') return CheckmarkCircle02Icon;
  if (status === 'failed' || status === 'expired') return Alert02Icon;
  return Clock01Icon;
}

interface ProofTransactionTelemetry {
  readonly data?: StageReceiptTelemetry;
  readonly isPending: boolean;
  readonly isError: boolean;
}

function ProofTransaction({
  chain,
  hash,
  telemetry,
}: {
  chain: number;
  hash: Hex;
  telemetry?: ProofTransactionTelemetry;
}) {
  const network = CHAIN_CONFIGS.get(chain);
  const supported = isAutomationChain(chain) || isFundsChain(chain);
  const cost = telemetry?.data?.executionGas;
  const blockNumber = telemetry?.data?.blockNumber ?? null;
  const timestamp = telemetry?.data?.timestamp ?? null;

  return (
    <div className="rb-proof-transaction">
      {network ? (
        <a
          className="rb-proof-tx-hash"
          href={`${network.explorerUrl}/tx/${hash}`}
          target="_blank"
          rel="noreferrer"
        >
          {hash}
          <HugeiconsIcon icon={ArrowUpRight01Icon} size={13} aria-hidden="true" />
        </a>
      ) : (
        <code className="rb-proof-tx-hash">{hash}</code>
      )}
      {typeof cost === 'bigint' ? (
        <p className="rb-proof-gas">
          Transaction execution gas {formatEther(cost)} {network?.nativeSymbol ?? 'ETH'}
        </p>
      ) : cost === null || telemetry?.isError ? (
        <p className="rb-proof-gas">Transaction execution gas unavailable.</p>
      ) : supported && telemetry?.isPending ? (
        <p className="rb-proof-gas">Reading transaction execution gas…</p>
      ) : null}
      {typeof timestamp === 'number' && (
        <p className="rb-proof-log">
          {blockNumber !== null ? `Block #${blockNumber.toLocaleString('en-US')} · ` : ''}
          {formatBlockTimestamp(timestamp)}
        </p>
      )}
    </div>
  );
}
