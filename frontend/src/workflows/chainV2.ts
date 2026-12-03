import {
  automationChainFor,
  BASE_MAINNET_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
  decodeWorkflowV2,
  defaultFundsChainFor,
  encodeWorkflowV2,
  executionCreditAbi,
  getChain,
  getFundsChain,
  isAutomationChain,
  isFundsChain,
  networkModeForChain,
  UNICHAIN_SEPOLIA_CHAIN_ID,
  usdcPerWethFromReserves,
  usdcPerWethFromSqrtPriceX96,
  validateWorkflowV2Program,
  workflowAgentFactoryV2Abi,
  workflowAgentV2Abi,
  workflowProgramValidatorV2Abi,
  workflowV2Action,
  workflowV2Trigger,
  workflowVaultFactoryV2Abi,
  workflowVaultV2Abi,
  workflowV2Limits,
  type FundsChainId,
  type NetworkMode,
  type SupportedChainId,
  type WeeklyBudgetAmounts,
  type WorkflowV2Program,
} from '@rulebook/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import {
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  encodeFunctionData,
  erc20Abi,
  formatUnits,
  isAddressEqual,
  keccak256,
  parseAbi,
  toFunctionSelector,
  zeroAddress,
  zeroHash,
  type Address,
  type Hex,
} from 'viem';
import { useAccount, useSendTransaction } from 'wagmi';

import type { SetupWallet } from '@/hooks/useAccountSetup';
import type { SetupFundingWallet } from '@/hooks/useAccountFunding';
import { useChainGuard } from '@/hooks/useChainGuard';
import {
  configuredFundsChainsFor,
  parseWorkflowV2TestnetDeployment,
  resolveWorkflowV2Deployment,
} from '@/lib/contracts';
import { describeError, formatContractError, SetupTransactionError } from '@/lib/errors';
import { useNetworkMode } from '@/lib/networkMode';
import { type SignatureDetails } from '@/lib/signatures';
import { publicClientFor } from '@/lib/wagmi';
import { workflowFundingIssues } from './fundingV2';

export type SettlementChain = FundsChainId;
type WalletChain = SupportedChainId | SignatureDetails['chainId'];

export const workflowV2Deployment = parseWorkflowV2TestnetDeployment();
export const workflowActivationEnabled = import.meta.env.VITE_WORKFLOW_V2_ACTIVATION === 'true';

export function workflowV2DeploymentFor(mode: NetworkMode = 'testnet') {
  return resolveWorkflowV2Deployment(mode);
}

export function configuredFundsChains(mode: NetworkMode = 'testnet'): readonly SettlementChain[] {
  return configuredFundsChainsFor(mode, workflowV2DeploymentFor(mode));
}

export function settlementFactory(chain: SettlementChain = UNICHAIN_SEPOLIA_CHAIN_ID) {
  const dep = workflowV2DeploymentFor(networkModeForChain(chain));
  return chain === BASE_SEPOLIA_CHAIN_ID || chain === BASE_MAINNET_CHAIN_ID
    ? dep?.base?.factory
    : dep?.unichain.factory;
}

export function workflowClient(chain: WalletChain) {
  return publicClientFor(chain);
}

const upgradeableFactoryAbi = parseAbi(['function admin() view returns (address)']);

async function requireUpgradeableFactory(chain: WalletChain, factory: Address) {
  try {
    await workflowClient(chain).readContract({
      address: factory,
      abi: upgradeableFactoryAbi,
      functionName: 'admin',
    });
  } catch (error) {
    if (
      error instanceof BaseError &&
      error.walk(
        (cause) =>
          cause instanceof ContractFunctionZeroDataError ||
          cause instanceof ContractFunctionRevertedError,
      )
    ) {
      throw new Error(
        'This deployment uses legacy contracts. Account creation and workflow activation require the proxy migration.',
      );
    }
    throw error;
  }
}

export function v2Network(chain: WalletChain) {
  return getChain(chain);
}

export function v2Explorer(chain: number, hash: Hex) {
  if (!isAutomationChain(chain) && !isFundsChain(chain)) return undefined;
  return `${v2Network(chain).explorerUrl}/tx/${hash}`;
}

const uniswapV2PairAbi = parseAbi([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
]);

const uniswapV3PoolAbi = parseAbi([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() view returns (uint128)',
]);

export interface PoolSpotPrice {
  readonly chainId: SettlementChain;
  readonly pair: Address;
  readonly price: bigint;
  readonly isV3: boolean;
  readonly updatedAt: number;
}

function isUsdcWethTokenOrder(token0: Address, token1: Address, usdc: Address, weth: Address) {
  return (
    (isAddressEqual(token0, usdc) && isAddressEqual(token1, weth)) ||
    (isAddressEqual(token0, weth) && isAddressEqual(token1, usdc))
  );
}

/**
 * Reads the live USDC/WETH spot price (1e18-scaled) from the configured pool/pair on `chain`.
 */
export async function readPoolSpotPrice(chain: SettlementChain): Promise<PoolSpotPrice> {
  const cfg = getFundsChain(chain);
  const client = workflowClient(chain);
  const isV3 = Boolean(cfg.poolFee && cfg.poolFee > 0);

  if (isV3) {
    const [token0, token1, slot0, liquidity] = await Promise.all([
      client.readContract({ address: cfg.pair, abi: uniswapV3PoolAbi, functionName: 'token0' }),
      client.readContract({ address: cfg.pair, abi: uniswapV3PoolAbi, functionName: 'token1' }),
      client.readContract({ address: cfg.pair, abi: uniswapV3PoolAbi, functionName: 'slot0' }),
      client.readContract({ address: cfg.pair, abi: uniswapV3PoolAbi, functionName: 'liquidity' }),
    ]);
    if (liquidity <= 0n) {
      throw new Error('Pool has no active liquidity.');
    }
    if (!isUsdcWethTokenOrder(token0, token1, cfg.usdc, cfg.weth)) {
      throw new Error('Configured pool does not match USDC/WETH.');
    }
    const price = usdcPerWethFromSqrtPriceX96(slot0[0], isAddressEqual(token0, cfg.usdc));
    return { chainId: chain, pair: cfg.pair, price, isV3: true, updatedAt: Date.now() };
  }

  const [token0, token1, reserves] = await Promise.all([
    client.readContract({ address: cfg.pair, abi: uniswapV2PairAbi, functionName: 'token0' }),
    client.readContract({ address: cfg.pair, abi: uniswapV2PairAbi, functionName: 'token1' }),
    client.readContract({ address: cfg.pair, abi: uniswapV2PairAbi, functionName: 'getReserves' }),
  ]);
  if (!isUsdcWethTokenOrder(token0, token1, cfg.usdc, cfg.weth)) {
    throw new Error('Configured pair does not match USDC/WETH.');
  }
  const price = usdcPerWethFromReserves(reserves[0], reserves[1], isAddressEqual(token0, cfg.usdc));
  return { chainId: chain, pair: cfg.pair, price, isV3: false, updatedAt: Date.now() };
}

export function weeklyLimitLabel(amount: bigint, decimals: number, asset: string) {
  return amount === 0n ? `${asset} unlimited` : `${formatUnits(amount, decimals)} ${asset}`;
}

export function formatWorkflowCaps(program: WorkflowV2Program, budget?: WeeklyBudgetAmounts) {
  const caps = [
    `${formatUnits(program.usdcCap, 6)} USDC per run`,
    `${formatUnits(program.wethCap, 18)} WETH per run`,
  ];
  if (budget) {
    caps.push(`${weeklyLimitLabel(budget.usdc, 6, 'USDC')} weekly`);
    caps.push(`${weeklyLimitLabel(budget.weth, 18, 'WETH')} weekly`);
  }
  return caps.join(', ');
}

const invalidProgramSelector = toFunctionSelector('InvalidProgram()');

export async function validateV2Program(encoded: Hex, program?: WorkflowV2Program) {
  const resolvedProgram = program ?? decodeWorkflowV2(encoded);
  const mode = networkModeForChain(
    isFundsChain(resolvedProgram.chain) ? resolvedProgram.chain : UNICHAIN_SEPOLIA_CHAIN_ID,
  );
  const fallbackChain = defaultFundsChainFor(mode);
  const chain: SettlementChain = isFundsChain(resolvedProgram.chain)
    ? resolvedProgram.chain
    : fallbackChain;
  const factoryChain: SettlementChain = settlementFactory(chain) ? chain : fallbackChain;
  const factory = settlementFactory(factoryChain);
  if (!factory) return;
  const client = workflowClient(factoryChain);
  const validator = await client.readContract({
    address: factory,
    abi: workflowVaultFactoryV2Abi,
    functionName: 'validator',
  });
  try {
    await client.readContract({
      address: validator,
      abi: workflowProgramValidatorV2Abi,
      functionName: 'validateProgram',
      args: [encoded],
    });
  } catch (cause) {
    const described = describeError(cause);
    if (described?.selector === invalidProgramSelector) {
      validateWorkflowV2Program(resolvedProgram);
      throw new Error(described.message, { cause });
    }
    throw cause;
  }
}

export async function readAgent(
  owner: Address,
  blockNumber?: bigint,
  mode: NetworkMode = 'testnet',
) {
  const dep = workflowV2DeploymentFor(mode);
  const factory = dep?.automationFactory;
  const client = workflowClient(automationChainFor(mode));
  return factory
    ? client.readContract({
        address: factory,
        abi: workflowAgentFactoryV2Abi,
        functionName: 'agentOf',
        args: [owner],
        blockNumber,
      })
    : zeroAddress;
}

export async function readVault(owner: Address, chain: SettlementChain, blockNumber?: bigint) {
  const factory = settlementFactory(chain);
  return factory
    ? workflowClient(chain).readContract({
        address: factory,
        abi: workflowVaultFactoryV2Abi,
        functionName: 'vaultOf',
        args: [owner],
        blockNumber,
      })
    : zeroAddress;
}

export function v2Entry(agent: Address, id: Hex, mode: NetworkMode = 'testnet') {
  return workflowClient(automationChainFor(mode)).readContract({
    address: agent,
    abi: workflowAgentV2Abi,
    functionName: 'entries',
    args: [id],
  });
}

export function v2Authorization(chain: SettlementChain, vault: Address, id: Hex) {
  return workflowClient(chain).readContract({
    address: vault,
    abi: workflowVaultV2Abi,
    functionName: 'authorizations',
    args: [id],
  });
}

export interface WorkflowWeeklyBudget {
  readonly usdcLimit: bigint;
  readonly wethLimit: bigint;
  readonly usdcSpent: bigint;
  readonly wethSpent: bigint;
  readonly usdcRemaining: bigint;
  readonly wethRemaining: bigint;
  readonly resetsAt: bigint;
  readonly revision: number;
}

/** The Vault view is the source of truth for weekly limits, usage, and the reset time. */
export async function readWorkflowWeeklyBudget(
  chain: SettlementChain,
  vault: Address,
  id: Hex,
): Promise<WorkflowWeeklyBudget> {
  const result = await workflowClient(chain).readContract({
    address: vault,
    abi: workflowVaultV2Abi,
    functionName: 'weeklyBudget',
    args: [id],
  });
  return {
    usdcLimit: result[0],
    wethLimit: result[1],
    usdcSpent: result[2],
    wethSpent: result[3],
    usdcRemaining: result[4],
    wethRemaining: result[5],
    resetsAt: result[6],
    revision: result[7],
  };
}

async function workflowVersion(
  agent: Address,
  vault: Address,
  id: Hex,
  chain: SettlementChain,
  preloadedEntry?: Awaited<ReturnType<typeof v2Entry>>,
) {
  const mode = networkModeForChain(chain);
  const autoClient = workflowClient(automationChainFor(mode));
  const client = workflowClient(chain);
  const [rawEntry, auth] = await Promise.all([
    preloadedEntry ?? v2Entry(agent, id, mode),
    v2Authorization(chain, vault, id),
  ]);
  const entryMatchesChain = rawEntry[5] === chain;
  const entry = (
    entryMatchesChain ? rawEntry : [zeroHash, 0n, 0n, 0n, 0, chain, 0n, 0n]
  ) as Awaited<ReturnType<typeof v2Entry>>;
  if (entry[1] === 0n && auth[1] === 0n)
    throw new Error('This workflow was not found for the connected wallet.');
  const staged = entryMatchesChain
    ? auth[1] > entry[1] && (auth[3] || entry[1] === 0n)
    : auth[1] > 0n;
  const readFromVault = staged || !entryMatchesChain;
  const title = readFromVault
    ? await client.readContract({
        address: vault,
        abi: workflowVaultV2Abi,
        functionName: 'titles',
        args: [id],
      })
    : await autoClient.readContract({
        address: agent,
        abi: workflowAgentV2Abi,
        functionName: 'titles',
        args: [id],
      });
  const active =
    entryMatchesChain && entry[4] !== 0 && auth[3] && entry[1] === auth[1] && entry[0] === auth[0];
  const partiallyPaused = !active && entryMatchesChain && entry[4] !== 0 && !auth[3];
  return {
    agent,
    vault,
    id,
    chain,
    entry,
    auth,
    title,
    active,
    staged,
    partiallyPaused,
    readFromVault,
  } as const;
}

async function readWorkflowVersionDetails(item: Awaited<ReturnType<typeof workflowVersion>>) {
  const mode = networkModeForChain(item.chain);
  const autoClient = workflowClient(automationChainFor(mode));
  const client = workflowClient(item.chain);
  const [program, memory, budget] = await Promise.all([
    item.readFromVault
      ? client.readContract({
          address: item.vault,
          abi: workflowVaultV2Abi,
          functionName: 'programs',
          args: [item.auth[0]],
        })
      : autoClient.readContract({
          address: item.agent,
          abi: workflowAgentV2Abi,
          functionName: 'programs',
          args: [item.entry[0]],
        }),
    client.readContract({
      address: item.vault,
      abi: workflowVaultV2Abi,
      functionName: 'workflowMemory',
      args: [item.id],
    }),
    readWorkflowWeeklyBudget(item.chain, item.vault, item.id),
  ]);
  return { ...item, program, budget, closed: memory[7], eligibleAt: memory[4] };
}

export interface WorkflowListResultV2 {
  readonly workflows: Awaited<ReturnType<typeof readWorkflowVersionDetails>>[];
  readonly failedChains: SupportedChainId[];
}

interface WorkflowReference {
  readonly chain: SettlementChain;
  readonly id: Hex;
}

export async function readWorkflowReferencesFromChain(
  owner: Address,
  mode: NetworkMode,
  signal?: AbortSignal,
) {
  const chains = configuredFundsChains(mode);
  const automationChain = automationChainFor(mode);
  const [agentResult, ...vaultResults] = await Promise.allSettled([
    (async () => {
      const agent = await readAgent(owner, undefined, mode);
      if (agent === zeroAddress) return [];
      const ids = await readAgentWorkflowIds(agent, mode);
      const entries = [];
      for (let start = 0; start < ids.length; start += 8) {
        signal?.throwIfAborted();
        const batch = ids.slice(start, start + 8);
        entries.push(
          ...(await Promise.allSettled(
            batch.map(async (id) => ({ id, entry: await v2Entry(agent, id, mode) })),
          )),
        );
      }
      return entries;
    })(),
    ...chains.map(async (chain) => {
      const vault = await readVault(owner, chain);
      if (vault === zeroAddress) return [];
      return workflowClient(chain).readContract({
        address: vault,
        abi: workflowVaultV2Abi,
        functionName: 'workflowIds',
      });
    }),
  ] as const);
  signal?.throwIfAborted();
  const failedChains: SupportedChainId[] = [];
  const items: WorkflowReference[] = [];
  if (agentResult.status === 'rejected') {
    failedChains.push(automationChain);
  } else {
    for (const result of agentResult.value.toReversed()) {
      if (result.status === 'rejected') {
        if (!failedChains.includes(automationChain)) failedChains.push(automationChain);
        continue;
      }
      const { id, entry } = result.value;
      const chain = entry[5];
      if (isFundsChain(chain) && chains.includes(chain)) items.push({ id, chain });
    }
  }
  for (const [index, chain] of chains.entries()) {
    const result = vaultResults[index];
    if (result?.status === 'fulfilled') {
      for (const id of result.value.toReversed()) items.push({ id, chain });
    } else {
      failedChains.push(chain);
    }
  }
  // Put Agent references first, newest known ID first within each source.
  const unique = new Map<string, WorkflowReference>();
  for (const item of items) {
    const key = `${item.chain}:${item.id.toLowerCase()}`;
    if (!unique.has(key)) unique.set(key, item);
  }
  return { items: [...unique.values()], failedChains };
}

export async function readWorkflowsV2(
  owner: Address,
  mode: NetworkMode,
  references: readonly WorkflowReference[],
  signal?: AbortSignal,
): Promise<WorkflowListResultV2> {
  const chains = configuredFundsChains(mode).filter((chain) =>
    references.some((row) => row.chain === chain),
  );
  if (!chains.length) return { workflows: [], failedChains: [] };
  const [agentResult, ...vaultResults] = await Promise.allSettled([
    readAgent(owner, undefined, mode),
    ...chains.map((chain) => readVault(owner, chain)),
  ] as const);
  signal?.throwIfAborted();
  if (agentResult.status === 'rejected') {
    return {
      workflows: [],
      failedChains: [
        automationChainFor(mode),
        ...chains.filter((_, index) => vaultResults[index]?.status === 'rejected'),
      ],
    };
  }
  const agent = agentResult.value;
  if (agent === zeroAddress) return { workflows: [], failedChains: chains };
  const failedSet = new Set<SettlementChain>();
  const vaults = new Map<SettlementChain, Address>();
  chains.forEach((chain, index) => {
    const result = vaultResults[index];
    if (!result || result.status === 'rejected' || result.value === zeroAddress) {
      failedSet.add(chain);
      return;
    }
    vaults.set(chain, result.value);
  });
  const selected = references.flatMap(({ chain, id }) => {
    const vault = vaults.get(chain);
    return vault ? [{ chain, id, vault }] : [];
  });
  const workflows: Awaited<ReturnType<typeof readWorkflowVersionDetails>>[] = [];
  for (let start = 0; start < selected.length; start += 4) {
    signal?.throwIfAborted();
    const batch = selected.slice(start, start + 4);
    const results = await Promise.allSettled(
      batch.map(async ({ chain, vault, id }) =>
        readWorkflowVersionDetails(await workflowVersion(agent, vault, id, chain)),
      ),
    );
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') workflows.push(result.value);
      else failedSet.add(batch[index]!.chain);
    });
  }
  signal?.throwIfAborted();
  return {
    workflows,
    failedChains: chains.filter((chain) => failedSet.has(chain)),
  };
}

/** Number of workflows currently enabled on the wallet's Agent, the array `MAX_ACTIVE` bounds. */
export async function readActiveWorkflowCount(owner: Address, mode: NetworkMode = 'testnet') {
  const agent = await readAgent(owner, undefined, mode);
  if (agent === zeroAddress) return 0;
  const ids = await readAgentWorkflowIds(agent, mode);
  const entries = await Promise.all(ids.map((id) => v2Entry(agent, id, mode)));
  return entries.filter((entry) => entry[4] !== 0).length;
}

function readAgentWorkflowIds(agent: Address, mode: NetworkMode) {
  return workflowClient(automationChainFor(mode)).readContract({
    address: agent,
    abi: workflowAgentV2Abi,
    functionName: 'workflowIds',
  });
}

export interface ActivePaymentWorkflow {
  readonly id: Hex;
  readonly title?: string;
}

export function paymentWorkflowConflictMessage(existingTitle?: string) {
  return `This Vault already has an active Vault receives USDC workflow${existingTitle ? ` (${existingTitle})` : ''}. Pause or complete it before activating another.`;
}

async function readPaymentWorkflowFromVault(
  chain: SettlementChain,
  vault: Address,
): Promise<ActivePaymentWorkflow | null> {
  if (vault === zeroAddress) return null;
  const client = workflowClient(chain);
  const id = await client.readContract({
    address: vault,
    abi: workflowVaultV2Abi,
    functionName: 'paymentWorkflow',
  });
  if (id === zeroHash) return null;
  const title = await client
    .readContract({
      address: vault,
      abi: workflowVaultV2Abi,
      functionName: 'titles',
      args: [id],
    })
    .catch(() => undefined);
  return { id, title: title || undefined };
}

/**
 * Returns the workflow currently occupying `WorkflowVaultV2.paymentWorkflow`, or null when the
 * wallet has no Vault or no active/staged payment-trigger workflow.
 */
export async function readPaymentWorkflow(
  owner: Address,
  chain: SettlementChain,
): Promise<ActivePaymentWorkflow | null> {
  const vault = await readVault(owner, chain);
  return readPaymentWorkflowFromVault(chain, vault);
}

export async function readWorkflowV2(
  owner: Address,
  id: Hex,
  mode: NetworkMode = 'testnet',
  preferredChain?: SettlementChain,
) {
  const chains = configuredFundsChains(mode);
  const [agent, vaultResults] = await Promise.all([
    readAgent(owner, undefined, mode),
    Promise.allSettled(chains.map((chain) => readVault(owner, chain))),
  ]);
  if (agent === zeroAddress) throw new Error('This wallet has no workflow account.');
  const failedChains: SettlementChain[] = [];
  const deployed: Array<{ chain: SettlementChain; vault: Address }> = [];
  chains.forEach((chain, index) => {
    const result = vaultResults[index];
    if (!result || result.status === 'rejected') {
      failedChains.push(chain);
      return;
    }
    if (result.value !== zeroAddress) {
      deployed.push({ chain, vault: result.value });
    }
  });
  if (!deployed.length) {
    if (failedChains.length > 0) {
      throw new Error(
        `Could not reach ${failedChains.map((chain) => v2Network(chain).name).join(' or ')} to load this workflow.`,
      );
    }
    throw new Error('This wallet has no workflow account.');
  }
  const entry = await v2Entry(agent, id, mode);
  if (preferredChain) {
    if (failedChains.includes(preferredChain)) {
      throw new Error(`Could not reach ${v2Network(preferredChain).name} to load this workflow.`);
    }
    const explicit = deployed.find((item) => item.chain === preferredChain);
    if (explicit) {
      try {
        const auth = await v2Authorization(explicit.chain, explicit.vault, id);
        if (auth[1] !== 0n || auth[3] || entry[5] === explicit.chain) {
          return await readWorkflowVersionDetails(
            await workflowVersion(agent, explicit.vault, id, explicit.chain, entry),
          );
        }
      } catch (cause) {
        throw new Error(
          `Could not reach ${v2Network(explicit.chain).name} to load this workflow.`,
          { cause },
        );
      }
    }
  }
  const entryChain = isFundsChain(entry[5]) ? entry[5] : undefined;
  if (entryChain && failedChains.includes(entryChain)) {
    throw new Error(`Could not reach ${v2Network(entryChain).name} to load this workflow.`);
  }
  const preferred = entryChain ? deployed.find((item) => item.chain === entryChain) : undefined;
  if (preferred) {
    return readWorkflowVersionDetails(
      await workflowVersion(agent, preferred.vault, id, preferred.chain, entry),
    );
  }
  for (const item of deployed) {
    try {
      const auth = await v2Authorization(item.chain, item.vault, id);
      if (auth[1] !== 0n || auth[3]) {
        return await readWorkflowVersionDetails(
          await workflowVersion(agent, item.vault, id, item.chain, entry),
        );
      }
    } catch {
      failedChains.push(item.chain);
    }
  }
  if (failedChains.length > 0) {
    const failedNames = chains
      .filter((chain) => failedChains.includes(chain))
      .map((chain) => v2Network(chain).name)
      .join(' or ');
    throw new Error(`Could not reach ${failedNames} to load this workflow.`);
  }
  throw new Error('This workflow was not found for the connected wallet.');
}

export async function readFundsV2(owner: Address, chain: SettlementChain) {
  const mode = networkModeForChain(chain);
  const autoChain = automationChainFor(mode);
  const autoClient = workflowClient(autoChain);
  const client = workflowClient(chain);
  const [autoBlock, fundsBlock] = await Promise.all([
    autoClient.getBlockNumber({ cacheTime: 0 }).catch(() => undefined),
    client.getBlockNumber({ cacheTime: 0 }).catch(() => undefined),
  ]);
  const [agent, vault] = await Promise.all([
    readAgent(owner, autoBlock, mode),
    readVault(owner, chain, fundsBlock),
  ]);
  const lasnaSystem = getChain(autoChain).systemContract;
  const factory = settlementFactory(chain);
  const proxy = factory
    ? await client.readContract({
        address: factory,
        abi: workflowVaultFactoryV2Abi,
        functionName: 'callbackProxy',
        blockNumber: fundsBlock,
      })
    : undefined;
  const [
    usdc,
    weth,
    watch,
    execution,
    watchDebt,
    executionDebt,
    native,
    agentNative,
    walletNative,
    walletWatch,
    linkedVault,
    vaultAgent,
  ] = await Promise.all([
    vault === zeroAddress
      ? zeroAddress
      : client.readContract({ address: vault, abi: workflowVaultV2Abi, functionName: 'usdc' }),
    vault === zeroAddress
      ? zeroAddress
      : client.readContract({ address: vault, abi: workflowVaultV2Abi, functionName: 'weth' }),
    agent === zeroAddress
      ? 0n
      : autoClient.readContract({
          address: lasnaSystem,
          abi: executionCreditAbi,
          functionName: 'reserves',
          args: [agent],
          blockNumber: autoBlock,
        }),
    vault === zeroAddress || !proxy
      ? 0n
      : client.readContract({
          address: proxy,
          abi: executionCreditAbi,
          functionName: 'reserves',
          args: [vault],
          blockNumber: fundsBlock,
        }),
    agent === zeroAddress
      ? 0n
      : autoBlock === undefined
        ? null
        : autoClient
            .readContract({
              address: lasnaSystem,
              abi: executionCreditAbi,
              functionName: 'debt',
              args: [agent],
              blockNumber: autoBlock,
            })
            .catch(() => null),
    vault === zeroAddress || !proxy
      ? 0n
      : fundsBlock === undefined
        ? null
        : client
            .readContract({
              address: proxy,
              abi: executionCreditAbi,
              functionName: 'debt',
              args: [vault],
              blockNumber: fundsBlock,
            })
            .catch(() => null),
    vault === zeroAddress ? 0n : client.getBalance({ address: vault }),
    agent === zeroAddress ? 0n : autoClient.getBalance({ address: agent }),
    client.getBalance({ address: owner }),
    autoClient.getBalance({ address: owner }),
    agent === zeroAddress
      ? zeroAddress
      : autoClient.readContract({
          address: agent,
          abi: workflowAgentV2Abi,
          functionName: 'vaults',
          args: [chain],
        }),
    vault === zeroAddress
      ? zeroAddress
      : client.readContract({ address: vault, abi: workflowVaultV2Abi, functionName: 'agent' }),
  ]);
  const vaultLinked =
    agent !== zeroAddress &&
    vault !== zeroAddress &&
    linkedVault !== zeroAddress &&
    isAddressEqual(linkedVault, vault) &&
    vaultAgent !== zeroAddress &&
    isAddressEqual(vaultAgent, agent);
  const tokenBalance = (token: Address, account: Address) =>
    token === zeroAddress
      ? 0n
      : client.readContract({
          address: token,
          abi: erc20Abi,
          functionName: 'balanceOf',
          args: [account],
        });
  const [stable, wrapped, refillAllowance, walletStable, walletWrapped] = await Promise.all([
    tokenBalance(usdc, vault),
    tokenBalance(weth, vault),
    usdc === zeroAddress
      ? 0n
      : client.readContract({
          address: usdc,
          abi: erc20Abi,
          functionName: 'allowance',
          args: [owner, vault],
        }),
    tokenBalance(usdc, owner),
    tokenBalance(weth, owner),
  ]);
  return {
    agent,
    vault,
    proxy,
    lasnaSystem,
    usdc,
    weth,
    watch,
    execution,
    watchDebt,
    executionDebt,
    native,
    agentNative,
    stable,
    wrapped,
    refillAllowance,
    walletStable,
    walletWrapped,
    walletNative,
    walletWatch,
    linkedVault,
    vaultAgent,
    vaultLinked,
  };
}

export function useWorkflowV2Wallet() {
  const { address: owner } = useAccount();
  const guard = useChainGuard();
  const { sendTransactionAsync } = useSendTransaction();
  const queries = useQueryClient();
  const { mode, automationChainId, automationName, nativeSymbol, defaultFundsChainId, deployment } =
    useNetworkMode();
  const autoClient = workflowClient(automationChainId);
  const locked = useRef(false);
  const prevModeRef = useRef(mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [transaction, setTransaction] = useState<{ chain: WalletChain; hash: Hex }>();

  useEffect(() => {
    if (prevModeRef.current === mode) return;
    prevModeRef.current = mode;
    setError(undefined);
    setStatus(undefined);
    setTransaction(undefined);
  }, [mode]);

  async function waitForState<T>(
    read: () => Promise<T>,
    ready: (state: T) => boolean,
    confirmedSetup?: { chain: WalletChain; hash: Hex },
  ) {
    setStatus(`Waiting for the confirmed change on ${mode}.`);
    let lastError: unknown;
    for (let attempt = 0; attempt < 12; attempt++) {
      try {
        const state = await read();
        if (ready(state)) return state;
      } catch (error) {
        // A load-balanced RPC can temporarily lack state at the transaction's receipt block.
        lastError = error;
      }
      await new Promise((resolve) => setTimeout(resolve, 750));
    }
    if (confirmedSetup) {
      throw new SetupTransactionError(
        confirmedSetup.chain,
        confirmedSetup.hash,
        'The transaction confirmed. Check the receipt and continue setup once the network has synced.',
        lastError,
      );
    }
    throw new Error(
      'The transaction confirmed. The network is still syncing its state. Reopen the draft to continue.',
    );
  }

  async function send(
    chain: WalletChain,
    target: Address,
    data: Hex,
    effect: string,
    amount = 'Network fees only',
    value = 0n,
    reviewedConnector?: string,
  ) {
    if (!owner) throw new Error('Connect your wallet first.');
    const client = workflowClient(chain);
    setStatus(effect);
    const hash = await guard(
      { chainId: chain, target, targetLabel: 'Contract address', effect, amount },
      owner,
      async (connector) =>
        sendTransactionAsync({
          connector,
          chainId: chain,
          account: owner,
          to: target,
          data,
          value,
          ...(isAutomationChain(chain)
            ? { maxPriorityFeePerGas: 1n, maxFeePerGas: (await client.getGasPrice()) * 2n + 1n }
            : {}),
        }),
      reviewedConnector,
      async () => {
        await client.estimateGas({ account: owner, to: target, data, value });
      },
    );
    setTransaction({ chain, hash });
    const receipt = await client
      .waitForTransactionReceipt({ hash, confirmations: 1, timeout: 120_000 })
      .catch((cause: unknown) => {
        throw new SetupTransactionError(
          chain,
          hash,
          'Confirmation is unavailable. Check the transaction before retrying.',
          cause,
        );
      });
    if (receipt.status !== 'success') {
      throw new SetupTransactionError(chain, hash, 'The signed transaction reverted.');
    }
    return receipt;
  }

  async function perform(task: (signer: Address) => Promise<void>) {
    if (!owner || locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await task(owner);
      return true;
    } catch (cause) {
      setError(formatContractError(cause, 'The wallet request failed.'));
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
      setStatus(undefined);
      void queries.invalidateQueries({ queryKey: ['workflow-v2'] });
    }
  }

  async function createAgent(signer: Address, reviewedConnector?: string) {
    const agentFactory = deployment?.automationFactory;
    if (!agentFactory) throw new Error(`This ${mode} deployment is unavailable.`);
    await requireUpgradeableFactory(automationChainId, agentFactory);
    const receipt = await send(
      automationChainId,
      agentFactory,
      encodeFunctionData({ abi: workflowAgentFactoryV2Abi, functionName: 'create' }),
      `Create your workflow Agent on ${automationName}.`,
      undefined,
      undefined,
      reviewedConnector,
    );
    return waitForState(
      () => readAgent(signer, receipt.blockNumber, mode),
      (address) => address !== zeroAddress,
      { chain: automationChainId, hash: receipt.transactionHash },
    );
  }

  async function createVault(
    signer: Address,
    agent: Address,
    reviewedConnector?: string,
    _mode?: 'mirror',
    chain: SettlementChain = defaultFundsChainId,
  ) {
    const vaultFactory = settlementFactory(chain);
    const agentFactory = deployment?.automationFactory;
    if (!vaultFactory || !agentFactory) throw new Error(`This ${mode} deployment is unavailable.`);
    await Promise.all([
      requireUpgradeableFactory(automationChainId, agentFactory),
      requireUpgradeableFactory(chain, vaultFactory),
    ]);
    const receipt = await send(
      chain,
      vaultFactory,
      encodeFunctionData({ abi: workflowVaultFactoryV2Abi, functionName: 'create', args: [agent] }),
      `Create your Vault on ${v2Network(chain).name}.`,
      undefined,
      undefined,
      reviewedConnector,
    );
    return waitForState(
      () => readVault(signer, chain, receipt.blockNumber),
      (address) => address !== zeroAddress,
      { chain, hash: receipt.transactionHash },
    );
  }

  const getVaultAgent = (vault: Address, chain: SettlementChain = defaultFundsChainId) =>
    workflowClient(chain).readContract({
      address: vault,
      abi: workflowVaultV2Abi,
      functionName: 'agent',
    });
  const getLink = (
    agent: Address,
    chain: SettlementChain = defaultFundsChainId,
    blockNumber?: bigint,
  ) =>
    autoClient.readContract({
      address: agent,
      abi: workflowAgentV2Abi,
      functionName: 'vaults',
      args: [chain],
      blockNumber,
    });

  async function linkVault(
    agent: Address,
    vault: Address,
    chain: SettlementChain = defaultFundsChainId,
    reviewedConnector?: string,
  ) {
    const linked = await getLink(agent, chain);
    if (linked !== zeroAddress) {
      if (isAddressEqual(linked, vault)) return;
      throw new Error(
        `This ${mode} Agent is already linked to another ${v2Network(chain).name} Vault.`,
      );
    }
    const receipt = await send(
      automationChainId,
      agent,
      encodeFunctionData({
        abi: workflowAgentV2Abi,
        functionName: 'linkVault',
        args: [chain, vault],
      }),
      `Link your ${v2Network(chain).name} Vault to ${automationName}.`,
      undefined,
      undefined,
      reviewedConnector,
    );
    await waitForState(
      () => getLink(agent, chain, receipt.blockNumber),
      (address) => isAddressEqual(address, vault),
      { chain: automationChainId, hash: receipt.transactionHash },
    );
  }

  async function ensure(signer: Address, chain: SettlementChain) {
    const [existingAgent, existingVault] = await Promise.all([
      readAgent(signer, undefined, mode),
      readVault(signer, chain),
    ]);
    const agent = existingAgent === zeroAddress ? await createAgent(signer) : existingAgent;
    const vault =
      existingVault === zeroAddress
        ? await createVault(signer, agent, undefined, undefined, chain)
        : existingVault;
    if (existingVault !== zeroAddress && !isAddressEqual(await getVaultAgent(vault, chain), agent))
      throw new Error(`This ${mode} Vault is linked to another Agent.`);
    await linkVault(agent, vault, chain);
    return { agent, vault };
  }

  function setupWalletForChain(chain: SettlementChain): SetupWallet {
    return {
      getAgent: async (signer) => {
        const agent = await readAgent(signer, undefined, mode);
        return agent === zeroAddress ? null : agent;
      },
      getVault: async (signer) => {
        const vault = await readVault(signer, chain);
        return vault === zeroAddress ? null : vault;
      },
      getLink: async (agent) => {
        const vault = await getLink(agent, chain);
        return vault === zeroAddress ? null : vault;
      },
      getVaultAgent: (vault) => getVaultAgent(vault, chain),
      createAgent,
      createVault: (signer, agent, reviewedConnector, mirrorMode) =>
        createVault(signer, agent, reviewedConnector, mirrorMode, chain),
      linkVault: (_signer, agent, vault, targetChain, reviewedConnector) =>
        linkVault(agent, vault, isFundsChain(targetChain) ? targetChain : chain, reviewedConnector),
    };
  }
  const setupWallet: SetupWallet = setupWalletForChain(defaultFundsChainId);

  function fundingWalletForChain(_chain: SettlementChain): SetupFundingWallet {
    return {
      readFunds: (_signer, targetChain) => readFundsV2(_signer, targetChain),
      depositWatchingCredit: async (_signer, agent, systemContract, amount, reviewedConnector) => {
        const receipt = await send(
          automationChainId,
          systemContract,
          encodeFunctionData({
            abi: executionCreditAbi,
            functionName: 'depositTo',
            args: [agent],
          }),
          `Deposit ${nativeSymbol} as watching credit on ${automationName}.`,
          `${formatUnits(amount, 18)} ${nativeSymbol}`,
          amount,
          reviewedConnector,
        );
        return receipt.transactionHash;
      },
      depositExecutionCredit: async (
        _signer,
        vault,
        proxy,
        targetChain,
        amount,
        reviewedConnector,
      ) => {
        const receipt = await send(
          targetChain,
          proxy,
          encodeFunctionData({
            abi: executionCreditAbi,
            functionName: 'depositTo',
            args: [vault],
          }),
          `Deposit ETH as execution credit on ${v2Network(targetChain).name}.`,
          `${formatUnits(amount, 18)} ETH`,
          amount,
          reviewedConnector,
        );
        return receipt.transactionHash;
      },
      depositUsdc: async (_signer, vault, usdc, targetChain, amount, reviewedConnector) => {
        const receipt = await send(
          targetChain,
          usdc,
          encodeFunctionData({
            abi: erc20Abi,
            functionName: 'transfer',
            args: [vault, amount],
          }),
          `Deposit USDC to your ${v2Network(targetChain).name} Vault.`,
          `${formatUnits(amount, 6)} USDC`,
          0n,
          reviewedConnector,
        );
        return receipt.transactionHash;
      },
    };
  }
  const fundingWallet: SetupFundingWallet = fundingWalletForChain(defaultFundsChainId);

  function activate(
    id: Hex,
    title: string,
    program: WorkflowV2Program,
    budget: WeeklyBudgetAmounts,
  ) {
    return perform(async (signer) => {
      if (!workflowActivationEnabled) throw new Error('New activations are disabled.');
      if (networkModeForChain(program.chain) !== mode) {
        throw new Error(
          `Switch to ${networkModeForChain(program.chain)} mode to activate this workflow.`,
        );
      }
      const chain = program.chain as SettlementChain;
      const client = workflowClient(chain);
      const factory = settlementFactory(chain);
      const agentFactory = deployment?.automationFactory;
      if (!factory || !agentFactory) throw new Error(`This ${mode} deployment is unavailable.`);
      await Promise.all([
        requireUpgradeableFactory(automationChainId, agentFactory),
        requireUpgradeableFactory(chain, factory),
      ]);
      const encoded = encodeWorkflowV2(program);
      await validateV2Program(encoded, program);
      const existingVault = await readVault(signer, chain);
      if (existingVault !== zeroAddress && program.trigger === workflowV2Trigger.payment) {
        const activePayment = await readPaymentWorkflowFromVault(chain, existingVault);
        if (activePayment && activePayment.id.toLowerCase() !== id.toLowerCase()) {
          throw new Error(paymentWorkflowConflictMessage(activePayment.title));
        }
      }
      const existingAgent = await readAgent(signer, undefined, mode);
      if (existingAgent === zeroAddress) {
        throw new Error('Complete account setup before activating a workflow.');
      }
      const { agent, vault } = await ensure(signer, chain);
      validateWorkflowV2Program(program, { vault });
      // The first activation creates the Vault, so its empty balance cannot block this call.
      // Once a Vault exists, an underfunded balance stops activation before any signatures.
      if (existingVault !== zeroAddress) {
        const funds = await readFundsV2(signer, chain);
        const fundingIssue = workflowFundingIssues(program, budget, funds).find(
          (issue) => issue.code !== 'vault-missing',
        );
        if (fundingIssue) throw new Error(fundingIssue.message);
      }
      const [entry, auth] = await Promise.all([
        v2Entry(agent, id, mode),
        v2Authorization(chain, vault, id),
      ]);
      if (entry[1] > 0n && entry[5] !== chain)
        throw new Error('Create a new workflow to change settlement networks.');
      // Enabling the same active workflow frees its own slot first; only a new slot can exceed
      // the cap. Check before any wallet prompt so the fifth workflow never costs a signature.
      if (
        entry[4] === 0 &&
        (await readActiveWorkflowCount(signer, mode)) >= workflowV2Limits.activePerAgent
      ) {
        throw new Error(
          `This wallet already has ${workflowV2Limits.activePerAgent} active workflows, the most one Agent can watch at once. Pause or complete one before activating another.`,
        );
      }
      const hash = keccak256(encoded);
      const stagedBudget = await readWorkflowWeeklyBudget(chain, vault, id);
      // A retry can only reuse a staged authorization whose program and budget both match.
      const staged =
        auth[3] &&
        auth[0] === hash &&
        auth[1] > entry[1] &&
        stagedBudget.usdcLimit === budget.usdc &&
        stagedBudget.wethLimit === budget.weth &&
        title ===
          (await client.readContract({
            address: vault,
            abi: workflowVaultV2Abi,
            functionName: 'titles',
            args: [id],
          }));
      const epoch = staged ? auth[1] : (auth[1] > entry[1] ? auth[1] : entry[1]) + 1n;
      if (!staged) {
        if (auth[3])
          await send(
            chain,
            vault,
            encodeFunctionData({
              abi: workflowVaultV2Abi,
              functionName: 'revoke',
              args: [id, auth[1]],
            }),
            'Revoke the earlier workflow authorization.',
          );
        await send(
          chain,
          vault,
          encodeFunctionData({
            abi: workflowVaultV2Abi,
            functionName: 'authorizeWithWeeklyBudget',
            args: [id, epoch, encoded, title, budget.usdc, budget.weth],
          }),
          `Authorize ${title} on ${v2Network(chain).name}.`,
          formatWorkflowCaps(program, budget),
        );
      }
      if (
        program.nodes.some((node) =>
          node.actions.some((step) => step.kind === workflowV2Action.refill),
        )
      ) {
        const token = await client.readContract({
          address: vault,
          abi: workflowVaultV2Abi,
          functionName: 'usdc',
        });
        const allowance = await client.readContract({
          address: token,
          abi: erc20Abi,
          functionName: 'allowance',
          args: [signer, vault],
        });
        if (allowance < program.usdcCap)
          await send(
            chain,
            token,
            encodeFunctionData({
              abi: erc20Abi,
              functionName: 'approve',
              args: [vault, program.usdcCap],
            }),
            'Allow your Vault to pull the configured refill from this wallet.',
            `${formatUnits(program.usdcCap, 6)} USDC total allowance`,
          );
      }
      const confirmed = await waitForState(
        async () => {
          const [state, weekly] = await Promise.all([
            v2Authorization(chain, vault, id),
            readWorkflowWeeklyBudget(chain, vault, id),
          ]);
          return { state, weekly };
        },
        ({ state, weekly }) =>
          state[3] &&
          state[0] === hash &&
          state[1] === epoch &&
          weekly.usdcLimit === budget.usdc &&
          weekly.wethLimit === budget.weth,
      );
      const enableData =
        confirmed.state[1] > 1n ||
        confirmed.weekly.usdcLimit > 0n ||
        confirmed.weekly.wethLimit > 0n
          ? encodeFunctionData({
              abi: workflowAgentV2Abi,
              functionName: 'enableWithBudget',
              args: [
                id,
                epoch,
                encoded,
                title,
                confirmed.state[2],
                {
                  usdcLimit: confirmed.weekly.usdcLimit,
                  wethLimit: confirmed.weekly.wethLimit,
                  usdcSpent: confirmed.weekly.usdcSpent,
                  wethSpent: confirmed.weekly.wethSpent,
                  weekStart:
                    confirmed.weekly.resetsAt >= 604_800n
                      ? confirmed.weekly.resetsAt - 604_800n
                      : 0n,
                  revision: confirmed.weekly.revision,
                },
              ],
            })
          : encodeFunctionData({
              abi: workflowAgentV2Abi,
              functionName: 'enable',
              args: [id, epoch, encoded, title, confirmed.state[2]],
            });
      await send(
        automationChainId,
        agent,
        enableData,
        `Enable ${title} on ${automationName}.`,
        formatWorkflowCaps(program, budget),
      );
    });
  }

  /** Edits only the weekly limits; the schedule, inactivity window, and recorded spend stay. */
  function setWeeklyBudget(
    item: Pick<Awaited<ReturnType<typeof readWorkflowV2>>, 'chain' | 'vault' | 'id'>,
    usdc: bigint,
    weth: bigint,
  ) {
    return perform(async () => {
      const [auth, staged] = await Promise.all([
        v2Authorization(item.chain, item.vault, item.id),
        readWorkflowWeeklyBudget(item.chain, item.vault, item.id),
      ]);
      if (auth[1] === 0n) throw new Error('Authorize this workflow before editing its budget.');
      await send(
        item.chain,
        item.vault,
        encodeFunctionData({
          abi: workflowVaultV2Abi,
          functionName: 'setWeeklyBudget',
          args: [item.id, auth[1], staged.revision, usdc, weth],
        }),
        'Change the weekly spending budget. Spending already recorded this week still counts.',
        `${weeklyLimitLabel(usdc, 6, 'USDC')} · ${weeklyLimitLabel(weth, 18, 'WETH')}`,
      );
    });
  }

  function pause(item: Awaited<ReturnType<typeof readWorkflowV2>>, requireReviewedVersion = false) {
    return perform(async () => {
      const { chain, agent, vault, id } = item;
      const itemMode = networkModeForChain(chain);
      const itemAutoChain = automationChainFor(itemMode);
      const [entry, auth] = await Promise.all([
        v2Entry(agent, id, itemMode),
        v2Authorization(chain, vault, id),
      ]);
      const watching = entry[5] === chain && entry[4] !== 0;
      if (
        requireReviewedVersion &&
        (auth[1] !== item.auth[1] || (watching && entry[1] !== item.entry[1]))
      ) {
        throw new Error('The workflow changed. Review its current version before archiving.');
      }
      if (auth[3])
        await send(
          chain,
          vault,
          encodeFunctionData({
            abi: workflowVaultV2Abi,
            functionName: 'revoke',
            args: [id, auth[1]],
          }),
          'Block new spending for this workflow.',
        );
      if (watching)
        await send(
          itemAutoChain,
          agent,
          encodeFunctionData({
            abi: workflowAgentV2Abi,
            functionName: 'disable',
            args: [id, entry[1]],
          }),
          `Stop new ${getChain(itemAutoChain).name} callbacks for this workflow.`,
        );
    });
  }

  function ensureVault(chain: SettlementChain) {
    return perform(async (signer) => {
      await ensure(signer, chain);
    });
  }

  const visibleTransaction =
    transaction &&
    (isAutomationChain(transaction.chain) || isFundsChain(transaction.chain)) &&
    networkModeForChain(transaction.chain) === mode
      ? transaction
      : undefined;

  return {
    owner,
    busy,
    status,
    error,
    transaction: visibleTransaction,
    perform,
    send,
    activate,
    pause,
    setWeeklyBudget,
    ensureVault,
    setupWallet,
    setupWalletForChain,
    fundingWallet,
    fundingWalletForChain,
  };
}
