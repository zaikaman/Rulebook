import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  LASNA_CHAIN_ID,
  UNICHAIN_SEPOLIA_CHAIN_ID,
  createWorkflowV2Recipe,
  encodeWorkflowV2,
  getChain,
  workflowAgentFactoryV2Abi,
  workflowAgentV2Abi,
  workflowV2RecentRunsResponseSchema,
  workflowVaultFactoryV2Abi,
  workflowVaultV2Abi,
} from '@rulebook/shared';
import { createWalletClient, erc20Abi, http, keccak256, publicActions, toHex } from 'viem';

import {
  ANVIL_LASNA_RPC_URL,
  ANVIL_RPC_URL,
  WORKFLOW_V2_AGENT_FACTORY_ADDRESS,
  WORKFLOW_V2_VAULT_FACTORY_ADDRESS,
} from './fixtureConfig';
import { approveSignature, fundFixtureWorkflowVault, installWallet } from './wallet';

const testnetProofs = workflowV2RecentRunsResponseSchema.parse(
  JSON.parse(
    readFileSync(
      new URL('../../deployments/workflows-v2-testnet-proofs.json', import.meta.url),
      'utf8',
    ),
  ),
);

test('keeps wallet-owned actions, listing copies, and proof available during a backend outage', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const funds = createWalletClient({ transport: http(ANVIL_RPC_URL) }).extend(publicActions);
  const reactive = createWalletClient({ transport: http(ANVIL_LASNA_RPC_URL) }).extend(
    publicActions,
  );
  const owner = (await funds.getAddresses())[12 + testInfo.retry];
  if (!owner) throw new Error('The offline test requires a dedicated Anvil wallet.');
  const wallet = { account: owner, chain: null } as const;
  const agentFactory = {
    address: WORKFLOW_V2_AGENT_FACTORY_ADDRESS,
    abi: workflowAgentFactoryV2Abi,
  } as const;
  const vaultFactory = {
    address: WORKFLOW_V2_VAULT_FACTORY_ADDRESS,
    abi: workflowVaultFactoryV2Abi,
  } as const;
  const settle = async (hash: ReturnType<typeof funds.writeContract>) =>
    expect((await funds.waitForTransactionReceipt({ hash: await hash })).status).toBe('success');
  const react = async (hash: ReturnType<typeof reactive.writeContract>) =>
    expect((await reactive.waitForTransactionReceipt({ hash: await hash })).status).toBe('success');
  await react(reactive.writeContract({ ...agentFactory, ...wallet, functionName: 'create' }));
  const agent = await reactive.readContract({
    ...agentFactory,
    functionName: 'agentOf',
    args: [owner],
  });
  await settle(
    funds.writeContract({ ...vaultFactory, ...wallet, functionName: 'create', args: [agent] }),
  );
  const vault = await funds.readContract({
    ...vaultFactory,
    functionName: 'vaultOf',
    args: [owner],
  });
  const agentContract = { address: agent, abi: workflowAgentV2Abi } as const;
  const vaultContract = { address: vault, abi: workflowVaultV2Abi } as const;
  const chain = UNICHAIN_SEPOLIA_CHAIN_ID;
  await react(
    reactive.writeContract({
      ...agentContract,
      ...wallet,
      functionName: 'linkVault',
      args: [chain, vault],
    }),
  );
  await fundFixtureWorkflowVault(owner, 10_000_000n);
  const title = 'Offline recurring transfer';
  const workflow = keccak256(toHex(`offline-recurring-transfer:${owner}`));
  const program = encodeWorkflowV2(
    createWorkflowV2Recipe(
      'recurring-transfer',
      {
        intervalSeconds: '3600',
        sendUsdc: '0.02',
        recipient: owner,
      },
      { chain },
    ),
  );
  await settle(
    funds.writeContract({
      ...vaultContract,
      ...wallet,
      functionName: 'authorize',
      args: [workflow, 1n, program, title],
    }),
  );
  await react(
    reactive.writeContract({
      ...agentContract,
      ...wallet,
      functionName: 'enable',
      args: [workflow, 1n, program, title, await funds.getBlockNumber()],
    }),
  );
  await react(
    reactive.writeContract({
      ...agentFactory,
      ...wallet,
      functionName: 'publish',
      args: [workflow, 'A public test workflow.'],
    }),
  );

  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // Chromium logs the aborts injected by Playwright as network diagnostics.
    if (message.type() === 'error' && !message.text().includes('net::ERR_FAILED'))
      errors.push(message.text());
  });
  await page.route('**/v3/**', (route) => route.abort());
  await page.route('**/v2/{assistant,rulewright}/**', (route) => route.abort());
  await page.route('**/v1/**', (route) => route.abort());
  await installWallet(page, owner);

  await page.goto('/workflows');
  await page.getByRole('button', { name: 'Connect wallet to start' }).click();
  await expect(page.getByText('Indexer offline', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Archived' })).toBeDisabled();
  const card = page.getByRole('link', { name: new RegExp(title) });
  await expect(card).toContainText('Watching for the next trigger');
  await card.click();
  await page.getByRole('link', { name: 'Edit workflow' }).click();
  await expect(page.getByLabel('Workflow name')).toHaveValue(title);
  await page.getByLabel('Workflow name').fill('Edited during outage');
  await expect(page.getByLabel('Workflow name')).toHaveValue('Edited during outage');
  await page.getByRole('button', { name: 'Ask Rulewright' }).click();
  await expect(page.getByRole('dialog', { name: 'Rulewright' })).toContainText(
    'Rulewright is offline',
  );
  await page
    .getByRole('dialog', { name: 'Rulewright' })
    .getByRole('button', { name: 'Close' })
    .click();

  await page.goto(`/workflows/${workflow}?chain=${chain}`);
  await page.getByRole('button', { name: 'Pause workflow' }).click();
  await approveSignature(page, getChain(chain).name);
  await approveSignature(page, 'Reactive Lasna', { switchNetwork: true });
  await expect(page.getByRole('link', { name: 'Review and activate' })).toBeVisible();
  await expect
    .poll(
      async () =>
        (
          await reactive.readContract({
            ...agentContract,
            functionName: 'entries',
            args: [workflow],
          })
        )[4],
    )
    .toBe(0);

  await page.goto('/account');
  await expect(page.getByText('Telegram is offline')).toBeVisible();
  await page.getByLabel('Funding action').click();
  await page.getByRole('option', { name: 'Withdraw USDC' }).click();
  await page.getByLabel('Amount (USDC)').fill('1');
  await page.getByRole('button', { name: 'Review transaction' }).click();
  const switchNetwork = page.getByRole('dialog', { name: `Switch to ${getChain(chain).name}` });
  await expect(
    switchNetwork.or(
      page.getByRole('dialog', { name: `Review signature on ${getChain(chain).name}` }),
    ),
  ).toBeVisible();
  await approveSignature(page, getChain(chain).name, {
    switchNetwork: await switchNetwork.isVisible(),
  });
  await expect
    .poll(() =>
      funds.readContract({
        address: getChain(chain).usdc,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [vault],
      }),
    )
    .toBe(9_000_000n);

  await page.getByRole('button', { name: 'Ask Bookkeeper' }).click();
  await expect(page.getByRole('dialog', { name: 'Bookkeeper' })).toContainText(
    'Bookkeeper is offline',
  );

  await page.goto('/marketplace');
  await expect(page.getByText('Marketplace indexer offline')).toBeVisible();
  await page.getByRole('link', { name: new RegExp(title) }).click();
  await page.getByRole('link', { name: 'Copy as draft' }).click();
  await expect(page).toHaveURL(/\/workflows\/new\?copy=/);
  await expect(page.getByLabel('Workflow name')).toHaveValue(title);

  const proof = testnetProofs.runs.find((run) => run.originChain === LASNA_CHAIN_ID)!;
  await page.goto('/proof');
  await expect(page.getByRole('heading', { name: 'Published verified runs' })).toBeVisible();
  await page.getByLabel('Run ID or transaction hash').fill(proof.lasnaTransaction);
  await page.getByRole('button', { name: 'Open proof', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Proof trail' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Proof trail' }).getByRole('link')).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Open run in Activity' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('validates and resets custom network endpoints on a mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://rpc.example.test/**', async (route) => {
    const request = route.request().postDataJSON();
    expect(request.method).toBe('eth_chainId');
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { jsonrpc: '2.0', id: request.id, result: toHex(UNICHAIN_SEPOLIA_CHAIN_ID) },
    });
  });
  await page.route('https://indexer.example.test/**', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { listings: [], nextCursor: null },
    }),
  );
  await page.goto('/marketplace');
  const open = page.getByRole('button', { name: 'Network endpoints' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Network endpoints' });
  const rpc = dialog.getByLabel('Reactive Lasna RPC');
  const indexer = dialog.getByLabel('Indexer base URL');
  await rpc.fill('https://rpc.example.test/');
  await dialog.getByRole('button', { name: 'Save endpoints' }).click();
  await expect(rpc).toHaveAccessibleDescription(/serves a different chain/);
  await rpc.clear();
  await indexer.fill('https://indexer.example.test/?');
  await dialog.getByRole('button', { name: 'Save endpoints' }).click();
  await expect(indexer).toHaveAccessibleDescription(/without a query string/);
  await indexer.fill('https://indexer.example.test/api/');
  const override = page.waitForRequest(
    (request) => new URL(request.url()).pathname === '/api/v3/marketplace',
  );
  await dialog.getByRole('button', { name: 'Save endpoints' }).click();
  await override;
  await expect(dialog).toHaveCount(0);
  await open.click();
  await expect(indexer).toHaveValue('https://indexer.example.test/api/');
  await dialog.getByRole('button', { name: 'Reset to defaults' }).click();
  await open.click();
  await expect(indexer).toHaveValue('');
});
