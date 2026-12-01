import {
  automationChainFor,
  estimateCreditRunway,
  executionCreditAbi,
  feeCreditWarningThreshold,
  formatCreditRunway,
  getChain,
  isAutomationChain,
  isFundsChain,
  workflowVaultFactoryV2Abi,
  type AutomationChainId,
  type FundsChainId,
  type NetworkMode,
} from '@rulebook/shared';
import {
  Alert02Icon,
  Coins01Icon,
  FlashIcon,
  InformationCircleIcon,
  Pulse01Icon,
  RefreshIcon,
} from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useQueries } from '@tanstack/react-query';
import { Link } from 'react-router';
import { formatEther, zeroAddress, type Address } from 'viem';

import { useNetworkMode, withNetworkQuery } from '@/lib/networkMode';
import { appRoutes } from '@/lib/routes';
import { Badge, RunwayReadout } from '@/ui';
import {
  configuredFundsChains,
  readAgent,
  readVault,
  settlementFactory,
  workflowClient,
} from './chainV2';
import { useChainGasPrices } from './useGasPrices';

export interface CreditLaneSpec {
  readonly kind: 'watching' | 'execution';
  readonly title: string;
  readonly unit: 'lREACT' | 'REACT' | 'ETH';
  readonly chain: AutomationChainId | FundsChainId;
}

export function workflowCreditsFor(mode: NetworkMode): readonly CreditLaneSpec[] {
  const autoChain = automationChainFor(mode);
  const auto = getChain(autoChain);
  return [
    { kind: 'watching', title: 'Watching credit', unit: auto.nativeSymbol, chain: autoChain },
    ...configuredFundsChains(mode).map((chain) => ({
      kind: 'execution' as const,
      title: 'Execution credit',
      unit: 'ETH' as const,
      chain,
    })),
  ];
}

export const workflowCredits = workflowCreditsFor('testnet');

export type CreditBalance = { reserve: bigint; debt: bigint; blockNumber: bigint };

export interface WorkflowCreditReading {
  readonly reserve: bigint;
  readonly debt: bigint;
  readonly threshold: bigint;
}

const creditIcons = {
  watching: Pulse01Icon,
  execution: FlashIcon,
} as const;

async function readCredit(
  owner: Address,
  chain: AutomationChainId | FundsChainId,
  mode: NetworkMode,
  previous: CreditBalance | null | undefined,
): Promise<CreditBalance | null> {
  const client = workflowClient(chain);
  const blockNumber = await client.getBlockNumber({ cacheTime: 0 });
  // A slower RPC node must not overwrite a balance already read at a newer block.
  if (previous && previous.blockNumber > blockNumber) return previous;
  const automation = isAutomationChain(chain);
  const beneficiary = await (automation
    ? readAgent(owner, blockNumber, mode)
    : readVault(owner, chain, blockNumber));
  if (beneficiary === zeroAddress) return null;
  const factory = automation ? undefined : settlementFactory(chain);
  if (!automation && !factory) return null;
  const target = automation
    ? getChain(chain).systemContract
    : await client.readContract({
        address: factory!,
        abi: workflowVaultFactoryV2Abi,
        functionName: 'callbackProxy',
        blockNumber,
      });
  const call = { address: target, abi: executionCreditAbi, args: [beneficiary] } as const;
  const [reserve, debt] = await Promise.all([
    client.readContract({ ...call, blockNumber, functionName: 'reserves' }),
    client.readContract({ ...call, blockNumber, functionName: 'debt' }),
  ]);
  return { reserve, debt, blockNumber };
}

function reserveCoverage(reserve: bigint, minimum: bigint) {
  if (minimum <= 0n) return 100;
  const percent = Number((reserve * 100n) / minimum);
  return Math.max(0, Math.min(100, percent));
}

function reading(
  balance: CreditBalance | null | undefined,
  chain: AutomationChainId | FundsChainId,
): WorkflowCreditReading | null {
  return balance
    ? { reserve: balance.reserve, debt: balance.debt, threshold: feeCreditWarningThreshold(chain) }
    : null;
}

/** Shared credit reads for the health surface and the fee notice; React Query dedupes the keys. */
export function useWorkflowCredits(owner?: Address, chain?: FundsChainId) {
  const { mode, automationChainId, defaultFundsChainId, isDeploymentConfigured } = useNetworkMode();
  const lanes = workflowCreditsFor(mode);
  const enabled = Boolean(owner && isDeploymentConfigured);
  const queries = useQueries({
    queries: lanes.map(({ chain: targetChain }) => ({
      queryKey: ['workflow-v2', 'fee-credit', mode, owner?.toLowerCase(), targetChain],
      enabled,
      queryFn: ({ client, queryKey }) =>
        readCredit(owner!, targetChain, mode, client.getQueryData<CreditBalance | null>(queryKey)),
      refetchInterval: 12_000,
      retry: 1,
    })),
  });
  const watching = queries[0]!;
  const execution = queries[1]!;
  const relevantIndices = lanes
    .map((credit, index) =>
      credit.kind === 'watching' || chain === undefined || credit.chain === chain ? index : -1,
    )
    .filter((index) => index >= 0);
  const byChain: Partial<Record<FundsChainId, WorkflowCreditReading | null>> = {};
  lanes.forEach((credit, index) => {
    if (credit.kind === 'execution') {
      byChain[credit.chain as FundsChainId] = reading(queries[index]?.data, credit.chain);
    }
  });
  const relevantQueries = relevantIndices.map((index) => queries[index]!);
  const vaultMissing =
    chain !== undefined
      ? relevantIndices.some(
          (index) => lanes[index]?.kind === 'execution' && queries[index]?.data === null,
        )
      : lanes.every((credit, index) => credit.kind === 'watching' || queries[index]?.data === null);
  return {
    lanes,
    enabled,
    queries,
    relevantIndices,
    watching,
    execution,
    byChain,
    readings: {
      watching: reading(watching.data, automationChainId),
      execution: reading(execution.data, defaultFundsChainId),
    },
    checking: relevantQueries.some((result) => result.isPending),
    unavailable: relevantQueries.some((result) => result.isError),
    needsSetup: watching.data === null || vaultMissing,
  };
}

export function WorkflowCreditNotice({
  owner,
  review = false,
  chain,
  readOnly = false,
  scheduleIntervalSeconds,
}: {
  owner?: Address;
  review?: boolean;
  chain?: FundsChainId;
  readOnly?: boolean;
  scheduleIntervalSeconds?: number;
}) {
  const { mode, automationName } = useNetworkMode();
  const scheduled = scheduleIntervalSeconds !== undefined;
  const credits = useWorkflowCredits(owner, chain);
  const { lanes, enabled, checking, unavailable, needsSetup, relevantIndices } = credits;
  const displayedBalances = enabled
    ? relevantIndices.flatMap((index) => {
        const credit = lanes[index]!;
        const result = credits.queries[index];
        const balance = result?.data;
        const minimum = feeCreditWarningThreshold(credit.chain);
        if (!result || !balance) return [];
        const needsAttention = balance.debt > 0n || balance.reserve < minimum;
        if (!needsAttention && !scheduled) return [];
        return [{ credit, ...balance, minimum, needsAttention, stale: result.isError }];
      })
    : [];
  const gasPrices = useChainGasPrices(
    displayedBalances.map(({ credit }) => credit.chain),
    mode,
  );
  if (!enabled) return null;
  if (!displayedBalances.length && !unavailable && !(review && (needsSetup || checking)))
    return null;

  const feesDue = displayedBalances.some(({ debt }) => debt > 0n);
  const lowReserve = displayedBalances.some(({ reserve, minimum }) => reserve < minimum);
  const status = feesDue
    ? { label: 'Fees due', tone: 'danger' as const }
    : lowReserve
      ? { label: 'Below suggested reserve', tone: 'paused' as const }
      : unavailable
        ? { label: 'Check failed', tone: 'danger' as const }
        : needsSetup
          ? { label: 'Setup required', tone: 'paused' as const }
          : checking
            ? { label: 'Checking', tone: undefined }
            : undefined;

  return (
    <section
      className={review ? 'rb-fee rb-fee--inline' : 'app-panel rb-fee'}
      aria-label="Workflow fee credit"
    >
      <header className="rb-fee-head">
        <span className="rb-fee-mark" aria-hidden="true">
          <HugeiconsIcon icon={Coins01Icon} size={18} strokeWidth={1.7} />
        </span>
        <div className="rb-fee-heading">
          <div className="rb-fee-title-row">
            <h2 className="app-panel-heading">Workflow fee credit</h2>
            {status && <Badge tone={status.tone}>{status.label}</Badge>}
          </div>
          <p className="rb-panel-copy">
            {feesDue
              ? 'Outstanding fees can delay runs. Add credit to clear the unpaid balance.'
              : lowReserve
                ? 'Suggested reserves are a top-up guideline. Workflows can run below them when credit covers network fees.'
                : `Credit pays for trigger monitoring on ${automationName} and settlement on ${configuredFundsChains(
                    mode,
                  )
                    .map((id) => getChain(id).name)
                    .join(' and ')}.`}
          </p>
        </div>
      </header>

      <div className="rb-fee-body">
        {checking && review && (
          <p className="rb-fee-status" role="status">
            Checking network credit…
          </p>
        )}
        {needsSetup && review && (
          <p className="rb-fee-status">
            Add watching and execution credit after your account and vault are created.{' '}
            <Link
              className="app-link"
              to={withNetworkQuery(
                chain ? `${appRoutes.account}?chain=${chain}` : appRoutes.account,
                mode,
              )}
            >
              Open Account &amp; Vault
            </Link>
          </p>
        )}

        {displayedBalances.length > 0 && (
          <ul className="rb-fee-lanes">
            {displayedBalances.map((balance, index) => {
              const { credit, reserve, debt, minimum, needsAttention, stale } = balance;
              const coverage = reserveCoverage(reserve, minimum);
              const chain = getChain(credit.chain);
              const icon = creditIcons[credit.kind];
              const gasPrice = gasPrices[index];
              const runCost = gasPrice?.data?.runCostWei;
              const runway = runCost
                ? estimateCreditRunway({
                    reserveWei: reserve,
                    debtWei: debt,
                    estimatedCostPerRunWei: runCost,
                  })
                : null;
              const fundingParams = new URLSearchParams({ credit: credit.kind });
              if (isFundsChain(credit.chain)) fundingParams.set('chain', String(credit.chain));
              if (scheduled) fundingParams.set('scheduleInterval', String(scheduleIntervalSeconds));
              return (
                <li
                  className="rb-fee-lane"
                  key={`${credit.kind}-${credit.chain}`}
                  data-chain-role={chain.role}
                  data-state={
                    stale ? 'stale' : debt > 0n ? 'due' : needsAttention ? 'low' : undefined
                  }
                >
                  <div className="rb-fee-lane-head">
                    <span className="rb-fee-lane-icon" aria-hidden="true">
                      <HugeiconsIcon icon={icon} size={17} strokeWidth={1.8} />
                    </span>
                    <div className="rb-fee-lane-identity">
                      <p className="rb-fee-lane-title">
                        {credit.title}
                        {needsAttention && (
                          <span data-tone={debt > 0n ? 'danger' : 'paused'}>
                            {' · '}
                            {debt > 0n ? 'Fees due' : 'Low'}
                          </span>
                        )}
                      </p>
                      <p className="rb-fee-lane-network">
                        {chain.name}
                        <span aria-hidden="true">·</span>
                        {credit.unit}
                      </p>
                    </div>
                    <Link
                      className="app-button rb-fee-action"
                      to={withNetworkQuery(`${appRoutes.account}?${fundingParams}`, mode)}
                    >
                      {readOnly ? 'Inspect in Account' : `Add ${credit.title.toLowerCase()}`}
                    </Link>
                  </div>

                  <dl className="rb-fee-metrics">
                    <div>
                      <dt>{stale ? 'Last read' : 'Reserve'}</dt>
                      <dd>
                        {formatEther(reserve)}
                        <span>{credit.unit}</span>
                      </dd>
                    </div>
                    {debt > 0n && (
                      <div data-tone="danger">
                        <dt>Fees owed</dt>
                        <dd>
                          {formatEther(debt)}
                          <span>{credit.unit}</span>
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt>Suggested reserve</dt>
                      <dd>
                        {formatEther(minimum)}
                        <span>{credit.unit}</span>
                      </dd>
                    </div>
                    {runway && !scheduled && (
                      <div>
                        <dt>Estimated run coverage</dt>
                        <dd>{formatCreditRunway(runway)}</dd>
                      </div>
                    )}
                  </dl>

                  {scheduled && (
                    <RunwayReadout
                      size="compact"
                      label="Estimated time left"
                      value={
                        runway
                          ? formatCreditRunway(runway, scheduleIntervalSeconds)
                          : gasPrice?.isPending
                            ? 'Estimating…'
                            : 'Estimate unavailable'
                      }
                    />
                  )}

                  <div className="rb-fee-coverage">
                    <div className="rb-fee-coverage-head">
                      <span>Reserve coverage</span>
                      <span>{coverage}% of suggested</span>
                    </div>
                    <div className="rb-fee-coverage-track" aria-hidden="true">
                      <span style={{ inlineSize: `${coverage}%` }} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {displayedBalances.length > 0 && (
          <p className="rb-fee-foot">
            <HugeiconsIcon icon={InformationCircleIcon} size={13} aria-hidden="true" />
            Credit is shared by workflows owned by the same wallet.
            {scheduled &&
              ' Estimates use gas prices and assume each scheduled run uses this credit.'}
          </p>
        )}

        {unavailable && (
          <div className="rb-fee-unavailable">
            <p role="status">
              <HugeiconsIcon icon={Alert02Icon} size={15} aria-hidden="true" />
              Some credit balances could not be checked.
            </p>
            <button
              className="app-button"
              type="button"
              onClick={() => credits.queries.forEach(({ refetch }) => void refetch())}
            >
              <HugeiconsIcon icon={RefreshIcon} size={14} aria-hidden="true" />
              Check again
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
