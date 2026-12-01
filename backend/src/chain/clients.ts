import {
  BASE_MAINNET_CHAIN_ID,
  BASE_SEPOLIA_CHAIN_ID,
  LASNA_CHAIN_ID,
  REACTIVE_MAINNET_CHAIN_ID,
  UNICHAIN_MAINNET_CHAIN_ID,
  UNICHAIN_SEPOLIA_CHAIN_ID,
} from '@rulebook/shared';
import {
  createPublicClient,
  defineChain,
  fallback,
  http,
  type Chain,
  type PublicClient,
} from 'viem';

import {
  BASE_MAINNET_DEFAULT_FALLBACK_RPC_URL,
  BASE_MAINNET_DEFAULT_RPC_URL,
  type AppConfig,
} from '../config.js';

/** Reactive Lasna, the automation network. */
export const lasnaChain: Chain = defineChain({
  id: LASNA_CHAIN_ID,
  name: 'Reactive Lasna',
  nativeCurrency: { name: 'Lasna REACT', symbol: 'REACT', decimals: 18 },
  rpcUrls: { default: { http: ['https://lasna-rpc.rnk.dev/'] } },
  blockExplorers: { default: { name: 'Reactscan', url: 'https://lasna.reactscan.net' } },
  testnet: true,
});

/** Unichain Sepolia, the funds network. */
export const unichainSepoliaChain: Chain = defineChain({
  id: UNICHAIN_SEPOLIA_CHAIN_ID,
  name: 'Unichain Sepolia',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['https://sepolia.unichain.org'] } },
  blockExplorers: {
    default: { name: 'Uniscan', url: 'https://sepolia.uniscan.xyz' },
  },
  testnet: true,
});

/** Base Sepolia, the funds and origin network. */
export const baseSepoliaChain: Chain = defineChain({
  id: BASE_SEPOLIA_CHAIN_ID,
  name: 'Base Sepolia',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['https://sepolia.base.org'] } },
  blockExplorers: {
    default: { name: 'BaseScan', url: 'https://sepolia.basescan.org' },
  },
  testnet: true,
});

/** Reactive Mainnet, the production automation network. */
export const reactiveMainnetChain: Chain = defineChain({
  id: REACTIVE_MAINNET_CHAIN_ID,
  name: 'Reactive Mainnet',
  nativeCurrency: { name: 'REACT', symbol: 'REACT', decimals: 18 },
  rpcUrls: { default: { http: ['https://mainnet-rpc.rnk.dev/'] } },
  blockExplorers: { default: { name: 'Reactscan', url: 'https://reactscan.net' } },
  testnet: false,
});

/** Unichain Mainnet, the production funds network. */
export const unichainMainnetChain: Chain = defineChain({
  id: UNICHAIN_MAINNET_CHAIN_ID,
  name: 'Unichain',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['https://mainnet.unichain.org'] } },
  blockExplorers: {
    default: { name: 'Uniscan', url: 'https://uniscan.xyz' },
  },
  testnet: false,
});

/** Base Mainnet, the production funds and origin network. */
export const baseMainnetChain: Chain = defineChain({
  id: BASE_MAINNET_CHAIN_ID,
  name: 'Base',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [BASE_MAINNET_DEFAULT_RPC_URL] } },
  blockExplorers: {
    default: { name: 'BaseScan', url: 'https://basescan.org' },
  },
  testnet: false,
});

export interface ChainClients {
  readonly lasna: PublicClient;
  readonly unichain: PublicClient;
  readonly base?: PublicClient;
  readonly reactiveMainnet?: PublicClient;
  readonly unichainMainnet?: PublicClient;
  readonly baseMainnet?: PublicClient;
}

function createResilientClient(chain: Chain, primary: string, alternate?: string): PublicClient {
  const urls = [
    ...new Set(
      [primary, alternate, ...chain.rpcUrls.default.http].filter((url): url is string =>
        Boolean(url),
      ),
    ),
  ];
  const transports = urls.map((url) => http(url, { timeout: 8_000, retryCount: 0 }));
  return createPublicClient({
    chain: { ...chain, rpcUrls: { default: { http: urls } } },
    transport: fallback(transports, { retryCount: 0 }),
  });
}

/**
 * Builds chain-scoped clients. Each transport lists the configured primary plus the documented
 * alternate endpoint, so a single flaky RPC does not stall the indexer.
 */
export function createChainClients(config: AppConfig): ChainClients {
  return {
    lasna: createResilientClient(lasnaChain, config.LASNA_RPC_URL, config.LASNA_RPC_FALLBACK_URL),
    unichain: createResilientClient(
      unichainSepoliaChain,
      config.UNICHAIN_RPC_URL,
      config.UNICHAIN_RPC_FALLBACK_URL,
    ),
    base: createResilientClient(
      baseSepoliaChain,
      config.BASE_SEPOLIA_RPC_URL,
      config.BASE_SEPOLIA_RPC_FALLBACK_URL,
    ),
    reactiveMainnet: createResilientClient(
      reactiveMainnetChain,
      config.REACTIVE_MAINNET_RPC_URL,
      config.REACTIVE_MAINNET_RPC_FALLBACK_URL,
    ),
    unichainMainnet: createResilientClient(
      unichainMainnetChain,
      config.UNICHAIN_MAINNET_RPC_URL,
      config.UNICHAIN_MAINNET_RPC_FALLBACK_URL,
    ),
    baseMainnet: createResilientClient(
      baseMainnetChain,
      config.BASE_MAINNET_RPC_URL ?? BASE_MAINNET_DEFAULT_RPC_URL,
      config.BASE_MAINNET_RPC_FALLBACK_URL ?? BASE_MAINNET_DEFAULT_FALLBACK_RPC_URL,
    ),
  };
}

/** Resolves the client for a chain id, or throws for an unconfigured chain. */
export function clientFor(clients: ChainClients, chainId: number): PublicClient {
  if (chainId === lasnaChain.id) return clients.lasna;
  if (chainId === unichainSepoliaChain.id) return clients.unichain;
  if (chainId === baseSepoliaChain.id && clients.base) return clients.base;
  if (chainId === reactiveMainnetChain.id && clients.reactiveMainnet)
    return clients.reactiveMainnet;
  if (chainId === unichainMainnetChain.id && clients.unichainMainnet)
    return clients.unichainMainnet;
  if (chainId === baseMainnetChain.id && clients.baseMainnet) return clients.baseMainnet;
  throw new Error(`No RPC client configured for chain ${chainId}`);
}

/** Reads the latest block number within the RPC health check deadline. */
export async function readRpcHead(client: PublicClient): Promise<bigint | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      client.getBlockNumber({ cacheTime: 0 }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('RPC ping timed out')), 4_000);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
