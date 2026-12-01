#!/usr/bin/env node
/**
 * Verifies all deployed Workflow V2 contracts across Sourcify v2, Blockscout v2,
 * and (when ETHERSCAN_API_KEY is set) Etherscan V2.
 *
 * Discovers factories, validators, and implementations from `deployments/*.json`,
 * queries on-chain sub-module addresses (`reactModule`, `feedbackModule`,
 * `settlementModule`), and includes the proof/demo `ERC1967Proxy` contracts from
 * the smoke records.
 *
 * Usage:
 *   node scripts/verify-contracts-v2.mjs [--check] [--chains 1301,1597] [--only sourcify|blockscout|etherscan]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, http, parseAbi } from 'viem';
import { resolveFoundryBinary } from './foundry-env.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const CONTRACTS_DIR = join(ROOT, 'contracts');
const FORGE = resolveFoundryBinary('forge', process.env.FORGE_PATH);

const SOURCIFY_V2_URL = 'https://sourcify.dev/server/v2';
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

const CHAIN_META = new Map([
  [
    1597,
    {
      name: 'Reactive Mainnet',
      role: 'automation',
      rpcEnv: 'REACTIVE_MAINNET_RPC_URL',
      defaultRpc: 'https://mainnet-rpc.rnk.dev/',
      blockscoutHost: null,
      etherscanSupported: false,
    },
  ],
  [
    5318007,
    {
      name: 'Reactive Lasna',
      role: 'automation',
      rpcEnv: 'LASNA_RPC_URL',
      defaultRpc: 'https://lasna-rpc.rnk.dev/',
      blockscoutHost: null,
      etherscanSupported: false,
    },
  ],
  [
    130,
    {
      name: 'Unichain',
      role: 'funds',
      rpcEnv: 'UNICHAIN_MAINNET_RPC_URL',
      defaultRpc: 'https://mainnet.unichain.org',
      blockscoutHost: 'unichain.blockscout.com',
      etherscanSupported: true,
    },
  ],
  [
    8453,
    {
      name: 'Base',
      role: 'funds',
      rpcEnv: 'BASE_MAINNET_RPC_URL',
      defaultRpc: 'https://mainnet.base.org',
      blockscoutHost: 'base.blockscout.com',
      etherscanSupported: true,
    },
  ],
  [
    1301,
    {
      name: 'Unichain Sepolia',
      role: 'funds',
      rpcEnv: 'UNICHAIN_RPC_URL',
      defaultRpc: 'https://sepolia.unichain.org',
      blockscoutHost: 'unichain-sepolia.blockscout.com',
      etherscanSupported: true,
    },
  ],
  [
    84532,
    {
      name: 'Base Sepolia',
      role: 'funds',
      rpcEnv: 'BASE_SEPOLIA_RPC_URL',
      defaultRpc: 'https://sepolia.base.org',
      blockscoutHost: 'base-sepolia.blockscout.com',
      etherscanSupported: true,
    },
  ],
]);

const MODULE_READ_ABI = parseAbi([
  'function reactModule() view returns (address)',
  'function feedbackModule() view returns (address)',
  'function settlementModule() view returns (address)',
]);

const IDENTIFIERS = {
  validator: 'src/workflow/v2/WorkflowProgramValidatorV2.sol:WorkflowProgramValidatorV2',
  agent: 'src/workflow/v2/WorkflowAgentV2.sol:WorkflowAgentV2',
  agentReact: 'src/workflow/v2/WorkflowAgentReactV2.sol:WorkflowAgentReactV2',
  agentFeedback: 'src/workflow/v2/WorkflowAgentFeedbackV2.sol:WorkflowAgentFeedbackV2',
  agentFactory: 'src/workflow/v2/WorkflowAgentFactoryV2.sol:WorkflowAgentFactoryV2',
  vault: 'src/workflow/v2/WorkflowVaultV2.sol:WorkflowVaultV2',
  vaultSettlement: 'src/workflow/v2/WorkflowVaultSettlementV2.sol:WorkflowVaultSettlementV2',
  vaultFactory: 'src/workflow/v2/WorkflowVaultFactoryV2.sol:WorkflowVaultFactoryV2',
  proxy: 'lib/openzeppelin-contracts/contracts/proxy/ERC1967/ERC1967Proxy.sol:ERC1967Proxy',
};

function parseArgs(argv) {
  let checkOnly = false;
  let chainsFilter = null;
  let onlyVerifier = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') {
      checkOnly = true;
    } else if (arg === '--chains') {
      const raw = argv[++i];
      if (!raw) throw new Error('--chains requires a comma-separated list of chain IDs');
      chainsFilter = new Set(raw.split(',').map((s) => Number(s.trim())));
    } else if (arg === '--only') {
      const raw = argv[++i]?.trim();
      if (!raw || !['sourcify', 'blockscout', 'etherscan'].includes(raw)) {
        throw new Error('--only must be one of: sourcify, blockscout, etherscan');
      }
      onlyVerifier = raw;
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }

  return { checkOnly, chainsFilter, onlyVerifier };
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

function loadCompilerVersion() {
  const artifactPath = join(
    CONTRACTS_DIR,
    'out',
    'WorkflowProgramValidatorV2.sol',
    'WorkflowProgramValidatorV2.json',
  );
  if (!existsSync(artifactPath)) {
    console.log('Building contracts to generate compiler metadata...');
    execFileSync(FORGE, ['build', '--root', CONTRACTS_DIR], { stdio: 'inherit' });
  }
  const artifact = readJson(artifactPath);
  const version = artifact?.metadata?.compiler?.version;
  if (!version) {
    throw new Error(`Missing compiler.version in ${artifactPath}`);
  }
  return version;
}

function loadBroadcastTxMap(chainId) {
  const txMap = new Map();
  const broadcastPath = join(
    CONTRACTS_DIR,
    'broadcast',
    'DeployWorkflowsV2.s.sol',
    String(chainId),
    'run-latest.json',
  );
  if (!existsSync(broadcastPath)) return txMap;
  const data = readJson(broadcastPath);
  for (const tx of data.transactions ?? []) {
    if (tx.contractAddress && tx.hash) {
      txMap.set(tx.contractAddress.toLowerCase(), tx.hash);
    }
  }
  return txMap;
}

function resolveRpcUrl(chainId) {
  const meta = CHAIN_META.get(chainId);
  if (!meta) throw new Error(`Unsupported chain ID: ${chainId}`);
  return process.env[meta.rpcEnv]?.trim() || meta.defaultRpc;
}

async function discoverContracts(chainsFilter) {
  const manifests = [
    {
      deployment: readJson(join(ROOT, 'deployments', 'workflows-v2-mainnet.json')),
      smoke: readJson(join(ROOT, 'deployments', 'workflows-v2-mainnet-smoke.json')),
    },
    {
      deployment: readJson(join(ROOT, 'deployments', 'workflows-v2.json')),
      smoke: readJson(join(ROOT, 'deployments', 'workflows-v2-smoke.json')),
    },
  ];

  const targets = [];

  for (const { deployment, smoke } of manifests) {
    for (const entry of deployment) {
      const chainId = Number(entry.chainId);
      if (chainsFilter && !chainsFilter.has(chainId)) continue;
      const meta = CHAIN_META.get(chainId);
      if (!meta) throw new Error(`Unknown chainId ${chainId} in manifest`);

      const client = createPublicClient({ transport: http(resolveRpcUrl(chainId)) });
      const broadcastTx = loadBroadcastTxMap(chainId);
      const txFor = (addr) => broadcastTx.get(addr.toLowerCase()) ?? null;

      if (meta.role === 'automation') {
        const reactModule = await client.readContract({
          address: entry.implementation,
          abi: MODULE_READ_ABI,
          functionName: 'reactModule',
        });
        const feedbackModule = await client.readContract({
          address: reactModule,
          abi: MODULE_READ_ABI,
          functionName: 'feedbackModule',
        });

        targets.push(
          {
            chainId,
            chainName: meta.name,
            label: 'WorkflowProgramValidatorV2',
            address: entry.validator,
            identifier: IDENTIFIERS.validator,
            creationTxHash: txFor(entry.validator),
            isProxy: false,
          },
          {
            chainId,
            chainName: meta.name,
            label: 'WorkflowAgentFeedbackV2',
            address: feedbackModule,
            identifier: IDENTIFIERS.agentFeedback,
            creationTxHash: null,
            isProxy: false,
          },
          {
            chainId,
            chainName: meta.name,
            label: 'WorkflowAgentReactV2',
            address: reactModule,
            identifier: IDENTIFIERS.agentReact,
            creationTxHash: txFor(reactModule),
            isProxy: false,
          },
          {
            chainId,
            chainName: meta.name,
            label: 'WorkflowAgentV2',
            address: entry.implementation,
            identifier: IDENTIFIERS.agent,
            creationTxHash: txFor(entry.implementation),
            isProxy: false,
          },
          {
            chainId,
            chainName: meta.name,
            label: 'WorkflowAgentFactoryV2',
            address: entry.address,
            identifier: IDENTIFIERS.agentFactory,
            creationTxHash: txFor(entry.address),
            isProxy: false,
          },
        );

        if (smoke?.agent && Number(smoke.automationChainId) === chainId) {
          targets.push({
            chainId,
            chainName: meta.name,
            label: 'ERC1967Proxy (Proof Agent)',
            address: smoke.agent,
            identifier: IDENTIFIERS.proxy,
            creationTxHash: null,
            isProxy: true,
            expectedImplName: 'WorkflowAgentV2',
          });
        }
      } else {
        const settlementModule = await client.readContract({
          address: entry.implementation,
          abi: MODULE_READ_ABI,
          functionName: 'settlementModule',
        });

        targets.push(
          {
            chainId,
            chainName: meta.name,
            label: 'WorkflowProgramValidatorV2',
            address: entry.validator,
            identifier: IDENTIFIERS.validator,
            creationTxHash: txFor(entry.validator),
            isProxy: false,
          },
          {
            chainId,
            chainName: meta.name,
            label: 'WorkflowVaultSettlementV2',
            address: settlementModule,
            identifier: IDENTIFIERS.vaultSettlement,
            creationTxHash: null,
            isProxy: false,
          },
          {
            chainId,
            chainName: meta.name,
            label: 'WorkflowVaultV2',
            address: entry.implementation,
            identifier: IDENTIFIERS.vault,
            creationTxHash: txFor(entry.implementation),
            isProxy: false,
          },
          {
            chainId,
            chainName: meta.name,
            label: 'WorkflowVaultFactoryV2',
            address: entry.address,
            identifier: IDENTIFIERS.vaultFactory,
            creationTxHash: txFor(entry.address),
            isProxy: false,
          },
        );

        const chainSmoke = smoke?.chains?.[String(chainId)];
        if (chainSmoke?.vault) {
          targets.push({
            chainId,
            chainName: meta.name,
            label: 'ERC1967Proxy (Proof Vault)',
            address: chainSmoke.vault,
            identifier: IDENTIFIERS.proxy,
            creationTxHash: null,
            isProxy: true,
            expectedImplName: 'WorkflowVaultV2',
          });
        }
      }
    }
  }

  return targets;
}

const stdJsonCache = new Map();
function getStandardJsonInput(contractIdentifier) {
  if (stdJsonCache.has(contractIdentifier)) {
    return stdJsonCache.get(contractIdentifier);
  }
  const raw = execFileSync(
    FORGE,
    [
      'verify-contract',
      '--root',
      CONTRACTS_DIR,
      '--show-standard-json-input',
      ZERO_ADDRESS,
      contractIdentifier,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const parsed = JSON.parse(raw);
  stdJsonCache.set(contractIdentifier, parsed);
  return parsed;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJsonWithBackoff(url, options = {}, attempts = 4) {
  let delayMs = 2000;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const res = await fetch(url, {
      ...options,
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 429 || res.status >= 500) {
      if (attempt === attempts) {
        const text = await res.text().catch(() => '');
        return { status: res.status, json: null, text };
      }
      await sleep(delayMs);
      delayMs *= 2;
      continue;
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, json, text };
  }
  throw new Error(`Unreachable backoff loop for ${url}`);
}

async function checkSourcify(target) {
  const url = `${SOURCIFY_V2_URL}/contract/${target.chainId}/${target.address}`;
  const { status, json } = await fetchJsonWithBackoff(url);
  if (status === 200 && json?.match) {
    return { verified: true, detail: json.match };
  }
  return { verified: false, detail: status === 404 ? 'not-verified' : `http-${status}` };
}

async function verifySourcify(target, compilerVersion) {
  const existing = await checkSourcify(target);
  if (existing.verified) {
    return { ok: true, status: `already-verified (${existing.detail})` };
  }

  const stdJsonInput = getStandardJsonInput(target.identifier);
  const submit = async (includeTxHash) => {
    const body = {
      stdJsonInput,
      compilerVersion,
      contractIdentifier: target.identifier,
      ...(includeTxHash && target.creationTxHash
        ? { creationTransactionHash: target.creationTxHash }
        : {}),
    };
    return fetchJsonWithBackoff(`${SOURCIFY_V2_URL}/verify/${target.chainId}/${target.address}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  };

  let res = await submit(true);
  if (res.status >= 400 && res.status < 500 && target.creationTxHash) {
    const msg = `${res.json?.message ?? ''} ${res.text ?? ''}`;
    if (/creationTransactionHash|transaction/i.test(msg)) {
      res = await submit(false);
    }
  }

  if (res.status === 200 && res.json?.match) {
    return { ok: true, status: `verified (${res.json.match})` };
  }
  if (res.status !== 202 || !res.json?.verificationId) {
    return {
      ok: false,
      status: `failed (http-${res.status}: ${res.json?.message ?? res.text.slice(0, 160)})`,
    };
  }

  const jobUrl = `${SOURCIFY_V2_URL}/verify/${res.json.verificationId}`;
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    await sleep(2500);
    const job = await fetchJsonWithBackoff(jobUrl);
    if (job.status !== 200 || !job.json) continue;
    if (!job.json.isJobCompleted) continue;
    const match = job.json.contract?.match;
    if (match) {
      return { ok: true, status: `verified (${match})` };
    }
    const errMsg = job.json.error?.message ?? JSON.stringify(job.json.error ?? job.json);
    return { ok: false, status: `failed (${errMsg.slice(0, 160)})` };
  }

  return { ok: false, status: 'failed (poll-timeout)' };
}

async function checkBlockscout(target) {
  const host = CHAIN_META.get(target.chainId)?.blockscoutHost;
  if (!host) return { skipped: true, detail: 'unsupported' };
  const url = `https://${host}/api/v2/smart-contracts/${target.address}`;
  const { status, json } = await fetchJsonWithBackoff(url);
  if (status === 403) {
    return { blocked: true, verified: false, detail: 'blocked-cloudflare' };
  }
  if (status !== 200 || !json) {
    return { verified: false, detail: `http-${status}` };
  }
  if (!json.is_verified) {
    return { verified: false, detail: 'not-verified' };
  }
  if (target.isProxy) {
    const hasExpectedImpl =
      json.proxy_type === 'eip1967' &&
      Array.isArray(json.implementations) &&
      json.implementations.some((impl) => impl.name === target.expectedImplName);
    return {
      verified: true,
      proxyResolved: hasExpectedImpl,
      detail: hasExpectedImpl
        ? `${json.name} -> ${target.expectedImplName}`
        : `${json.name} (impl-unresolved)`,
    };
  }
  return { verified: true, detail: json.name || 'verified' };
}

function submitBlockscoutViaForge(target, host) {
  execFileSync(
    FORGE,
    [
      'verify-contract',
      '--root',
      CONTRACTS_DIR,
      '--chain',
      String(target.chainId),
      '--verifier',
      'blockscout',
      '--verifier-url',
      `https://${host}/api`,
      '--watch',
      target.address,
      target.identifier,
    ],
    { encoding: 'utf8', stdio: 'pipe', maxBuffer: 32 * 1024 * 1024 },
  );
}

async function verifyBlockscout(target, compilerVersion) {
  const host = CHAIN_META.get(target.chainId)?.blockscoutHost;
  if (!host) return { ok: true, status: 'n/a' };

  const existing = await checkBlockscout(target);
  if (existing.blocked) {
    return { ok: true, blocked: true, status: 'blocked-cloudflare' };
  }
  if (existing.verified && (!target.isProxy || existing.proxyResolved)) {
    return { ok: true, status: `already-verified (${existing.detail})` };
  }

  if (!existing.verified) {
    const stdJsonInput = getStandardJsonInput(target.identifier);
    const shortName = target.identifier.split(':')[1];

    const submitStandardInput = async (contractName) => {
      let delayMs = 2000;
      for (let attempt = 1; attempt <= 4; attempt++) {
        const form = new FormData();
        form.append('compiler_version', `v${compilerVersion}`);
        form.append('contract_name', contractName);
        form.append('license_type', 'mit');
        form.append('autodetect_constructor_args', 'true');
        form.append(
          'files[0]',
          new Blob([JSON.stringify(stdJsonInput)], { type: 'application/json' }),
          'standard-input.json',
        );

        const res = await fetch(
          `https://${host}/api/v2/smart-contracts/${target.address}/verification/via/standard-input`,
          { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) },
        );
        if ((res.status === 429 || res.status >= 500) && attempt < 4) {
          await sleep(delayMs);
          delayMs *= 2;
          continue;
        }
        const text = await res.text();
        return { status: res.status, text };
      }
      return { status: 429, text: 'Too many requests after retries' };
    };

    let submitRes = await submitStandardInput(shortName);
    if (submitRes.status === 403) {
      return { ok: true, blocked: true, status: 'blocked-cloudflare' };
    }
    if (submitRes.status >= 400) {
      submitRes = await submitStandardInput(target.identifier);
    }
    if (submitRes.status >= 400) {
      try {
        submitBlockscoutViaForge(target, host);
      } catch (err) {
        return {
          ok: false,
          status: `failed (http-${submitRes.status}: ${submitRes.text.slice(0, 140)} | forge: ${String(err.message).slice(0, 100)})`,
        };
      }
    }

    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      await sleep(3000);
      const polled = await checkBlockscout(target);
      if (polled.blocked) {
        return { ok: true, blocked: true, status: 'blocked-cloudflare' };
      }
      if (polled.verified) {
        if (target.isProxy && !polled.proxyResolved) {
          return { ok: false, status: `verified-proxy-unresolved (${polled.detail})` };
        }
        return { ok: true, status: `verified (${polled.detail})` };
      }
    }
    return { ok: false, status: 'failed (poll-timeout)' };
  }

  // Blockscout resolves proxy implementations asynchronously after implementation verification.
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    await sleep(3000);
    const polled = await checkBlockscout(target);
    if (polled.blocked) {
      return { ok: true, blocked: true, status: 'blocked-cloudflare' };
    }
    if (polled.verified && polled.proxyResolved) {
      return { ok: true, status: `already-verified (${polled.detail})` };
    }
  }
  return { ok: false, status: `proxy-unresolved (${existing.detail})` };
}

function verifyEtherscan(target, apiKey) {
  const meta = CHAIN_META.get(target.chainId);
  if (!meta?.etherscanSupported) return { ok: true, status: 'n/a' };
  if (!apiKey) return { ok: true, skipped: true, status: 'skipped (no ETHERSCAN_API_KEY)' };

  try {
    execFileSync(
      FORGE,
      [
        'verify-contract',
        '--root',
        CONTRACTS_DIR,
        '--chain',
        String(target.chainId),
        '--verifier',
        'etherscan',
        '--etherscan-api-key',
        apiKey,
        '--guess-constructor-args',
        '--watch',
        target.address,
        target.identifier,
      ],
      { encoding: 'utf8', stdio: 'pipe', maxBuffer: 32 * 1024 * 1024 },
    );
    return { ok: true, status: 'verified' };
  } catch (err) {
    const out = `${err.stdout ?? ''} ${err.stderr ?? ''} ${err.message ?? ''}`;
    if (/already verified/i.test(out)) {
      return { ok: true, status: 'already-verified' };
    }
    return { ok: false, status: `failed (${out.trim().slice(0, 140)})` };
  }
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

async function main() {
  const { checkOnly, chainsFilter, onlyVerifier } = parseArgs(process.argv.slice(2));
  const compilerVersion = loadCompilerVersion();
  const targets = await discoverContracts(chainsFilter);
  if (!targets.length) {
    throw new Error('No matching deployment targets found.');
  }

  const runSourcify = !onlyVerifier || onlyVerifier === 'sourcify';
  const runBlockscout = !onlyVerifier || onlyVerifier === 'blockscout';
  const runEtherscan = !onlyVerifier || onlyVerifier === 'etherscan';
  const etherscanKey = process.env.ETHERSCAN_API_KEY?.trim() || '';

  console.log(
    `Discovered ${targets.length} contract(s) across ${new Set(targets.map((t) => t.chainId)).size} chain(s) (solc ${compilerVersion}).`,
  );

  const rows = targets.map((t) => ({
    Chain: `${t.chainName} (${t.chainId})`,
    Contract: t.label,
    Address: t.address,
    Sourcify: runSourcify ? 'pending' : 'skipped',
    Blockscout: runBlockscout && CHAIN_META.get(t.chainId)?.blockscoutHost ? 'pending' : 'n/a',
    Etherscan: runEtherscan && CHAIN_META.get(t.chainId)?.etherscanSupported ? 'pending' : 'n/a',
  }));

  let hasFailure = false;

  if (checkOnly) {
    await runWithConcurrency(targets, 4, async (target, idx) => {
      if (runSourcify) {
        const s = await checkSourcify(target);
        rows[idx].Sourcify = s.verified ? `PASS (${s.detail})` : `FAIL (${s.detail})`;
        if (!s.verified) hasFailure = true;
      }
      if (runBlockscout && CHAIN_META.get(target.chainId)?.blockscoutHost) {
        const b = await checkBlockscout(target);
        if (b.blocked) {
          rows[idx].Blockscout = 'BLOCKED (Cloudflare 403)';
        } else if (b.verified && (!target.isProxy || b.proxyResolved)) {
          rows[idx].Blockscout = `PASS (${b.detail})`;
        } else {
          rows[idx].Blockscout = `FAIL (${b.detail})`;
          hasFailure = true;
        }
      }
      if (runEtherscan && CHAIN_META.get(target.chainId)?.etherscanSupported) {
        rows[idx].Etherscan = etherscanKey ? 'not-checked-in-read-mode' : 'skipped (no key)';
      }
    });
  } else {
    if (runSourcify) {
      console.log('\n[1/3] Verifying on Sourcify v2...');
      await runWithConcurrency(targets, 2, async (target, idx) => {
        const res = await verifySourcify(target, compilerVersion);
        rows[idx].Sourcify = res.status;
        if (!res.ok) hasFailure = true;
        console.log(
          `  Sourcify [${target.chainId}] ${target.label} (${target.address}): ${res.status}`,
        );
      });
    }

    if (runBlockscout) {
      console.log('\n[2/3] Verifying on Blockscout v2...');
      // Group by chain and process sequentially within each chain so implementations
      // verify before their ERC1967Proxy targets.
      const byChain = new Map();
      targets.forEach((target, idx) => {
        if (!CHAIN_META.get(target.chainId)?.blockscoutHost) return;
        const list = byChain.get(target.chainId) ?? [];
        list.push({ target, idx });
        byChain.set(target.chainId, list);
      });

      await Promise.all(
        [...byChain.values()].map(async (chainItems) => {
          for (const { target, idx } of chainItems) {
            const res = await verifyBlockscout(target, compilerVersion);
            rows[idx].Blockscout = res.status;
            if (!res.ok) hasFailure = true;
            console.log(
              `  Blockscout [${target.chainId}] ${target.label} (${target.address}): ${res.status}`,
            );
          }
        }),
      );
    }

    if (runEtherscan) {
      console.log('\n[3/3] Etherscan V2 verification...');
      if (!etherscanKey) {
        console.log(
          '  Skipped Etherscan V2 (ETHERSCAN_API_KEY is not set). To run later:\n  ETHERSCAN_API_KEY=<key> npm run verify:contracts -- --only etherscan',
        );
        targets.forEach((target, idx) => {
          if (CHAIN_META.get(target.chainId)?.etherscanSupported) {
            rows[idx].Etherscan = 'skipped (no key)';
          }
        });
      } else {
        for (let idx = 0; idx < targets.length; idx++) {
          const target = targets[idx];
          if (!CHAIN_META.get(target.chainId)?.etherscanSupported) continue;
          const res = verifyEtherscan(target, etherscanKey);
          rows[idx].Etherscan = res.status;
          if (!res.ok) hasFailure = true;
          console.log(
            `  Etherscan [${target.chainId}] ${target.label} (${target.address}): ${res.status}`,
          );
        }
      }
    }
  }

  console.log('\nVerification Summary:');
  console.table(rows);
  if (hasFailure) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error?.stack || error?.message || String(error));
  process.exitCode = 1;
});
