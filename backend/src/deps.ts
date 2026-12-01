import type { AppConfig } from './config.js';
import type { TelegramService } from './telegram/service.js';
import type { RulewrightService } from './rulewright/service.js';
import type { AssistantService } from './assistant/service.js';

export interface IndexerCursorHealth {
  readonly chain_id: number;
  readonly last_block: number;
  readonly updated_at: string;
}

export interface RpcHealth {
  readonly chain_id: number;
  readonly rpc_ok: boolean;
  readonly confirmedHead?: number | null;
}

export interface IndexerChainScope {
  readonly deployment: string;
  readonly chain: number;
}

export interface IndexerHealthSnapshot {
  readonly lag_seconds: number;
  readonly cursors: readonly IndexerCursorHealth[];
  readonly expected_chains?: number;
  readonly scopes?: readonly IndexerChainScope[];
}

/** Everything the HTTP layer needs, injected so tests can run without Supabase or RPC. */
export interface ServerDeps {
  readonly config: AppConfig;
  readonly databaseReachable: () => Promise<boolean>;
  readonly rpcHealth: () => Promise<RpcHealth[]>;
  readonly indexerHealth?: () => Promise<IndexerHealthSnapshot>;
  readonly telegram?: TelegramService;
  readonly rulewright?: RulewrightService;
  readonly assistant?: AssistantService;
}
