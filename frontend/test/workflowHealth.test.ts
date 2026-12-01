import {
  BASE_MAINNET_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
  createWorkflowV2Recipe,
  deriveWorkflowHealth,
  formatTimestamp,
  insufficientVaultBalanceSelector,
  type WorkflowHealthInput,
} from '@rulebook/shared';
import { describe, expect, it } from 'vitest';
import type { Address } from 'viem';

import { workflowHealthHref } from '../src/workflows/health.js';

const recipient: Address = '0x0000000000000000000000000000000000000001';
const executionThreshold = 100_000_000_000_000n;
const watchingThreshold = 50_000_000_000_000_000n;

function recurringTransfer() {
  return createWorkflowV2Recipe('recurring-transfer', {
    intervalSeconds: '3600',
    sendUsdc: '0.02',
    recipient,
  });
}

function incomeSweep() {
  return createWorkflowV2Recipe('income-sweep', {
    minimumPaymentUsdc: '1',
    sendUsdc: '0.5',
    recipient,
  });
}

function input(overrides: Partial<WorkflowHealthInput> = {}): WorkflowHealthInput {
  return {
    active: true,
    readyToActivate: false,
    closed: false,
    program: recurringTransfer(),
    executionCredit: null,
    watchingCredit: null,
    budget: null,
    funding: null,
    lastRun: null,
    ...overrides,
  };
}

describe('workflow health', () => {
  it('names a payment workflow that has not received a payment', () => {
    const health = deriveWorkflowHealth(input({ program: incomeSweep() }));
    expect(health).toMatchObject({
      code: 'waiting-payment',
      label: 'Waiting for a payment',
      tone: 'active',
      attention: false,
    });
  });

  it('watches for the next trigger on a healthy scheduled workflow', () => {
    expect(deriveWorkflowHealth(input())).toMatchObject({
      code: 'watching',
      tone: 'active',
      fix: 'activity',
    });
  });

  it('reports a workflow whose signed expiry has passed before calling it paused', () => {
    const program = { ...recurringTransfer(), expires: 1n };
    expect(deriveWorkflowHealth(input({ active: false, program }))).toMatchObject({
      code: 'expired',
      label: 'Expired',
      tone: 'paused',
      fix: 'edit',
      fixLabel: 'Edit expiry',
      attention: true,
    });
    expect(deriveWorkflowHealth(input({ program })).summary).toContain(formatTimestamp(1));
  });

  it('keeps watching a workflow whose expiry is still ahead', () => {
    const program = { ...recurringTransfer(), expires: 4_000_000_000n };
    expect(deriveWorkflowHealth(input({ program }))).toMatchObject({ code: 'watching' });
  });

  it('distinguishes paused workflows from workflows waiting for activation', () => {
    expect(deriveWorkflowHealth(input({ active: false }))).toMatchObject({
      code: 'paused',
      label: 'Paused',
      fix: 'edit',
    });
    expect(deriveWorkflowHealth(input({ active: false, partiallyPaused: true }))).toMatchObject({
      code: 'pause-incomplete',
      label: 'Still watching on Lasna',
      tone: 'danger',
      fix: 'pause',
      fixLabel: 'Finish pausing',
      attention: true,
    });
    expect(deriveWorkflowHealth(input({ active: false, readyToActivate: true }))).toMatchObject({
      code: 'ready',
      label: 'Ready to activate',
      fixLabel: 'Finish activation',
    });
  });

  it('reports a pending run when execution reserves are below the suggested amount', () => {
    const health = deriveWorkflowHealth(
      input({
        executionCredit: {
          reserve: executionThreshold - 1n,
          debt: 0n,
          threshold: executionThreshold,
        },
        lastRun: { status: 'pending', reason: null, reasonCode: null, recovery: null },
      }),
    );
    expect(health).toMatchObject({
      code: 'callback-pending',
      label: 'Callback pending',
      fix: 'run',
    });
  });

  it('reports actual unpaid execution fees even above the suggested reserve', () => {
    const debt = deriveWorkflowHealth(
      input({
        executionCredit: {
          reserve: executionThreshold + 1n,
          debt: 1n,
          threshold: executionThreshold,
        },
      }),
    );
    expect(debt).toMatchObject({
      code: 'execution-credit',
      label: 'Execution fees due',
      tone: 'danger',
      fix: 'execution-credit',
      attention: true,
    });
    expect(debt.summary).toContain('0.000000000000000001 ETH');
  });

  it('reports the active status when reserves are low or empty and there are no unpaid fees', () => {
    expect(
      deriveWorkflowHealth(
        input({
          executionCredit: { reserve: 0n, debt: 0n, threshold: executionThreshold },
          watchingCredit: {
            reserve: watchingThreshold - 1n,
            debt: 0n,
            threshold: watchingThreshold,
          },
        }),
      ),
    ).toMatchObject({
      code: 'watching',
      label: 'Watching for the next trigger',
      tone: 'active',
      fix: 'activity',
    });
  });

  it('reports the asset whose weekly budget is used up', () => {
    const health = deriveWorkflowHealth(
      input({
        budget: {
          usdcLimit: 10_000_000n,
          usdcRemaining: 0n,
          wethLimit: 0n,
          wethRemaining: 0n,
          resetsAt: 1_800_000_000n,
        },
      }),
    );
    expect(health).toMatchObject({
      code: 'budget',
      label: 'Budget reached',
      tone: 'paused',
      fix: 'weekly-budget',
    });
    expect(health.summary).toContain('USDC');
    expect(health.summary).toContain(
      formatTimestamp(1_800_000_000n, { weekday: 'short', second: undefined }),
    );
  });

  it('reports a Vault that cannot fund one run before any failed run', () => {
    const health = deriveWorkflowHealth(input({ funding: { usdc: 600_000n, weth: 0n } }));
    expect(health).toMatchObject({
      code: 'funding',
      label: 'Vault short of funds',
      tone: 'paused',
      fix: 'account',
      fixLabel: 'Add funds to the Vault',
      attention: true,
    });
    expect(health.summary).toContain('0.6 USDC');
  });

  it('names both assets when the Vault is short of USDC and WETH', () => {
    const health = deriveWorkflowHealth(input({ funding: { usdc: 1_000_000n, weth: 10n ** 17n } }));
    expect(health.summary).toContain('1 USDC');
    expect(health.summary).toContain('0.1 WETH');
  });

  it('treats a shortfall-skipped run as funding, not a failure', () => {
    const health = deriveWorkflowHealth(
      input({
        lastRun: {
          status: 'skipped',
          reason: 'The Vault did not hold enough of the asset this run needed.',
          reasonCode: insufficientVaultBalanceSelector,
          recovery: 'balances',
        },
      }),
    );
    expect(health).toMatchObject({
      code: 'funding',
      label: 'Vault short of funds',
      tone: 'paused',
      fix: 'account',
      attention: true,
    });
    expect(health.summary).toContain('was skipped');
  });

  it('still reports a skipped run with another reason as watching', () => {
    expect(
      deriveWorkflowHealth(
        input({
          lastRun: {
            status: 'skipped',
            reason: 'Run would exceed the weekly spending budget',
            reasonCode: '0x12345678',
            recovery: 'limits',
          },
        }),
      ).code,
    ).toBe('watching');
  });

  it('does not treat an unlimited weekly budget as reached', () => {
    expect(
      deriveWorkflowHealth(
        input({
          budget: {
            usdcLimit: 0n,
            usdcRemaining: 0n,
            wethLimit: 0n,
            wethRemaining: 0n,
            resetsAt: 0n,
          },
        }),
      ).code,
    ).toBe('watching');
  });

  it('shows a dispatched callback before an older failure', () => {
    expect(
      deriveWorkflowHealth(
        input({
          lastRun: { status: 'pending', reason: null, reasonCode: null, recovery: null },
        }),
      ),
    ).toMatchObject({
      code: 'callback-pending',
      label: 'Callback pending',
      fix: 'run',
      attention: false,
    });
  });

  it('reports a grace-period payout separately from a pending callback', () => {
    const health = deriveWorkflowHealth(
      input({
        lastRun: { status: 'in grace period', reason: null, reasonCode: null, recovery: null },
      }),
    );
    expect(health).toMatchObject({
      code: 'grace-period',
      label: 'Inactivity payout in grace period',
      tone: 'info',
      fix: 'run',
      attention: true,
    });
    expect(health.summary).toContain('24 hours');
    const eligibleAt = 1_800_000_000n;
    const scheduledPayout = deriveWorkflowHealth(input({ eligibleAt }));
    expect(scheduledPayout.summary).toContain(formatTimestamp(eligibleAt));
  });

  it('clears the grace period immediately once eligibleAt resets to 0 via checkIn()', () => {
    expect(
      deriveWorkflowHealth(
        input({
          eligibleAt: 0n,
          lastRun: { status: 'in grace period', reason: null, reasonCode: null, recovery: null },
        }),
      ),
    ).toMatchObject({
      code: 'watching',
      attention: false,
    });
  });

  it('keeps a failed run actionable with its recovery target', () => {
    const health = deriveWorkflowHealth(
      input({
        lastRun: {
          status: 'failed',
          reason: 'The wallet or Vault had insufficient tokens.',
          reasonCode: '0x12345678',
          recovery: 'balances',
        },
      }),
    );
    expect(health).toMatchObject({
      code: 'run-failed',
      label: 'Last run failed',
      tone: 'danger',
      fix: 'account',
      fixLabel: 'Open Account & Vault',
      attention: true,
    });
    expect(health.summary).toContain('insufficient tokens');
  });

  it('reports an expired run and a completed one-time workflow', () => {
    expect(
      deriveWorkflowHealth(
        input({
          lastRun: { status: 'expired', reason: null, reasonCode: null, recovery: null },
        }),
      ),
    ).toMatchObject({ code: 'run-expired', label: 'Last run unconfirmed', fix: 'run' });
    expect(deriveWorkflowHealth(input({ closed: true }))).toMatchObject({
      code: 'completed',
      label: 'Completed',
      attention: false,
    });
  });

  it('attributes Base Sepolia network name to unpaid execution fees', () => {
    const baseProgram = createWorkflowV2Recipe(
      'recurring-transfer',
      { intervalSeconds: '3600', sendUsdc: '0.02', recipient },
      { chain: BASE_SEPOLIA_CHAIN_ID },
    );
    const health = deriveWorkflowHealth(
      input({
        program: baseProgram,
        executionCredit: { reserve: 0n, debt: 1n, threshold: executionThreshold },
      }),
    );
    expect(health.summary).toContain('Base Sepolia');
  });

  it('builds network-aware health fix hrefs without leaking automation chains into ?chain=', () => {
    const wfId = `0x${'1'.repeat(64)}`;
    const runId = `0x${'2'.repeat(64)}`;
    const execution = deriveWorkflowHealth(
      input({
        executionCredit: { reserve: 0n, debt: 1n, threshold: executionThreshold },
      }),
    );
    expect(workflowHealthHref(execution, wfId, null, BASE_MAINNET_CHAIN_ID, 'mainnet')).toBe(
      `/account?credit=execution&chain=${BASE_MAINNET_CHAIN_ID}&network=mainnet`,
    );

    const watching = deriveWorkflowHealth(
      input({
        watchingCredit: { reserve: 0n, debt: 1n, threshold: watchingThreshold },
      }),
    );
    expect(watching.label).toBe('Watching fees due');
    expect(workflowHealthHref(watching, wfId, null, BASE_MAINNET_CHAIN_ID, 'mainnet')).toBe(
      '/account?credit=watching&network=mainnet',
    );

    const budget = deriveWorkflowHealth(
      input({
        budget: {
          usdcLimit: 10_000_000n,
          usdcRemaining: 0n,
          wethLimit: 0n,
          wethRemaining: 0n,
          resetsAt: 1_800_000_000n,
        },
      }),
    );
    expect(workflowHealthHref(budget, wfId, null, BASE_MAINNET_CHAIN_ID, 'mainnet')).toBe(
      `/workflows/${wfId}?budget=1&chain=${BASE_MAINNET_CHAIN_ID}&network=mainnet#weekly-budget`,
    );

    const pending = deriveWorkflowHealth(
      input({ lastRun: { status: 'pending', reason: null, reasonCode: null, recovery: null } }),
    );
    expect(workflowHealthHref(pending, wfId, runId, BASE_MAINNET_CHAIN_ID, 'mainnet')).toBe(
      `/runs/${runId}?network=mainnet`,
    );
  });
});
