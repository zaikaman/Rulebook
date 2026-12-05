import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { workflowV2RecentRunsResponseSchema } from '@rulebook/shared';

import { FIXTURE_FRONTEND_URL } from './fixtureConfig';

const appUrl = process.env.RULEBOOK_E2E_LIVE_APP ?? FIXTURE_FRONTEND_URL;

test.use({ viewport: { width: 1440, height: 940 } });

test('defaults to Testnet and cleanly switches between Testnet and Mainnet without errors', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto(`${appUrl}/workflows`);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  const testnetToggle = page.getByTestId('network-mode-testnet');
  const mainnetToggle = page.getByTestId('network-mode-mainnet');
  const activeNetwork = page.getByTestId('active-automation-network');
  const sidebarMode = page.getByTestId('sidebar-network-mode');
  const sidebarAutomation = page.getByTestId('sidebar-automation-network');
  const sidebarFundsSummary = page.getByTestId('sidebar-funds-summary');
  const sidebarNote = page.getByTestId('sidebar-network-note');

  await expect(testnetToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(mainnetToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(activeNetwork).toContainText('Reactive Lasna');
  await expect(sidebarMode).toHaveText('Testnet');
  await expect(sidebarAutomation).toContainText('Reactive Lasna');
  await expect(sidebarFundsSummary).toContainText('Unichain Sepolia');

  await mainnetToggle.click();
  await expect(mainnetToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(testnetToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(activeNetwork).toContainText('Reactive Mainnet');
  await expect(sidebarMode).toHaveText('Mainnet');
  await expect(sidebarMode).toHaveAttribute('data-tone', 'paused');
  await expect(sidebarAutomation).toContainText('Reactive Mainnet');
  await expect(sidebarFundsSummary).toContainText('Unichain');
  await expect(sidebarFundsSummary).not.toContainText('Sepolia');
  await expect(sidebarNote).not.toContainText('Reactive Lasna');
  await expect(page.getByText('Mainnet contracts are not deployed yet')).toBeVisible();

  await page.reload();
  await expect(mainnetToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(activeNetwork).toContainText('Reactive Mainnet');
  await expect(sidebarMode).toHaveText('Mainnet');
  await expect(sidebarMode).toHaveAttribute('data-tone', 'paused');
  await expect(sidebarAutomation).toContainText('Reactive Mainnet');
  await expect(sidebarFundsSummary).toContainText('Unichain');
  await expect(sidebarFundsSummary).not.toContainText('Sepolia');
  await expect(sidebarNote).not.toContainText('Reactive Lasna');

  await page.getByRole('button', { name: 'Switch to Testnet' }).click();
  await expect(testnetToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(activeNetwork).toContainText('Reactive Lasna');
  await expect(sidebarMode).toHaveText('Testnet');
  await expect(sidebarAutomation).toContainText('Reactive Lasna');
  await expect(page.getByText('Mainnet contracts are not deployed yet')).toBeHidden();

  expect(pageErrors).toEqual([]);
});

test('?network= query parameter scopes the session without mutating localStorage', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  await page.goto(`${appUrl}/workflows`);
  await page.evaluate(() => window.localStorage.clear());

  await page.goto(`${appUrl}/runs/nonexistent-run?network=mainnet`);
  await expect(page.getByTestId('network-mode-mainnet')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.localStorage.getItem('rulebook.networkMode'))).toBeNull();

  // Visiting /workflows without ?network= falls back to stored mode (testnet).
  await page.goto(`${appUrl}/workflows`);
  await expect(page.getByTestId('network-mode-testnet')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('active-automation-network')).toContainText('Reactive Lasna');
  await expect(page.getByTestId('sidebar-network-mode')).toHaveText('Testnet');
  await expect(page.getByTestId('sidebar-automation-network')).toContainText('Reactive Lasna');

  // Explicitly clicking Mainnet persists, then ?network=testnet temporarily views Testnet without overwriting Mainnet.
  await page.getByTestId('network-mode-mainnet').click();
  expect(await page.evaluate(() => window.localStorage.getItem('rulebook.networkMode'))).toBe(
    'mainnet',
  );
  await page.goto(`${appUrl}/marketplace?network=testnet`);
  await expect(page.getByTestId('network-mode-testnet')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('navigation').getByRole('link', { name: 'Workflows', exact: true }).click();
  await expect(page).toHaveURL(/\/workflows\?network=testnet$/);
  await page.reload();
  await expect(page.getByTestId('network-mode-testnet')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => window.localStorage.getItem('rulebook.networkMode'))).toBe(
    'mainnet',
  );
  await page.route(
    (url) => url.pathname === '/v3/demo',
    (route) =>
      route.fulfill({
        json: { available: false, owner: null, network: 'testnet', featuredRuns: [] },
      }),
  );
  await page.goto(appUrl);
  await page.route(
    (url) =>
      url.pathname ===
      '/v3/runs/0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca',
    async (route) => {
      const record = readFileSync(
        new URL('../../deployments/workflows-v2-mainnet-proofs.json', import.meta.url),
        'utf8',
      );
      const { runs } = workflowV2RecentRunsResponseSchema.parse(JSON.parse(record));
      await route.fulfill({ json: runs.find((run) => route.request().url().includes(run.id)) });
    },
  );
  await page.getByRole('link', { name: 'Inspect live mainnet proof' }).click();
  await expect(page).toHaveURL(
    /\/runs\/0xe29576b69d1aa9edcd1cb9dd69b1bb1c530c107c430581e2ff6aa0572078f7ca\?network=mainnet$/,
  );
  await expect(
    page.getByRole('link', { name: 'See the second branch on Testnet' }),
  ).toHaveAttribute(
    'href',
    /\/runs\/0xfa496fb75cc35521f8bdc9baf81a48ec3553d8a2c60202d889fea014d603f0de\?network=testnet$/,
  );
  await page.reload();
  const previewLink = page.getByRole('link', { name: 'Try the income sweep' });
  await expect(previewLink).toBeInViewport();
  await previewLink.click();
  await expect(page).toHaveURL(/\/workflows\/preview\/income-sweep\?network=testnet$/);
  await expect(page.getByTestId('network-mode-testnet')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Test this workflow' })).toBeVisible();

  expect(pageErrors).toEqual([]);
});

test('/workflows/:id/edit shows MainnetUnavailableCallout when mainnet is unconfigured', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  await page.goto(
    `${appUrl}/workflows/0x1111111111111111111111111111111111111111111111111111111111111111/edit?network=mainnet`,
  );

  await expect(page.getByText('Mainnet contracts are not deployed yet')).toBeVisible();
  await expect(
    page.getByText('Editing workflows requires deployed Mainnet Agent and Vault factories.'),
  ).toBeVisible();
  await expect(page.getByText('This wallet has no workflow account.')).toBeHidden();

  await page.getByRole('button', { name: 'Switch to Testnet' }).click();
  await expect(page.getByTestId('network-mode-testnet')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('active-automation-network')).toContainText('Reactive Lasna');
  await expect(page.getByText('Mainnet contracts are not deployed yet')).toBeHidden();

  expect(pageErrors).toEqual([]);
});

test('mobile navigation switches cleanly between Testnet and Mainnet without overflow', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${appUrl}/workflows`);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();

  const mobileBar = page.getByTestId('mobile-network-bar');
  const mobileMode = page.getByTestId('mobile-network-mode');
  const testnetToggle = page.getByTestId('mobile-network-mode-testnet');
  const mainnetToggle = page.getByTestId('mobile-network-mode-mainnet');

  await expect(mobileBar).toBeVisible();
  await expect(mobileMode).toHaveText('Testnet');
  await expect(testnetToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(mainnetToggle).toHaveAttribute('aria-pressed', 'false');

  await mainnetToggle.click();
  await expect(mobileBar).toHaveAttribute('data-network-mode', 'mainnet');
  await expect(mobileMode).toHaveText('Mainnet · Real funds');
  await expect(mobileMode).toHaveAttribute('data-tone', 'paused');
  await expect(mainnetToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(testnetToggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('Mainnet contracts are not deployed yet')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  await page.reload();
  await expect(mobileBar).toHaveAttribute('data-network-mode', 'mainnet');
  await expect(mobileMode).toHaveText('Mainnet · Real funds');
  await expect(mainnetToggle).toHaveAttribute('aria-pressed', 'true');

  await testnetToggle.click();
  await expect(mobileBar).toHaveAttribute('data-network-mode', 'testnet');
  await expect(mobileMode).toHaveText('Testnet');
  await expect(testnetToggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Mainnet contracts are not deployed yet')).toBeHidden();

  expect(pageErrors).toEqual([]);
});

test('mobile navigation warns on ?network=mainnet deep links and shows automation chain on tablet', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${appUrl}/workflows?network=mainnet`);

  const mobileBar = page.getByTestId('mobile-network-bar');
  const mobileMode = page.getByTestId('mobile-network-mode');
  const mobileAutomation = page.getByTestId('mobile-automation-network');

  await expect(mobileBar).toHaveAttribute('data-network-mode', 'mainnet');
  await expect(mobileMode).toBeVisible();
  await expect(mobileMode).toHaveText('Mainnet · Real funds');
  await expect(mobileMode).toHaveAttribute('data-tone', 'paused');
  await expect(page.getByTestId('mobile-network-mode-mainnet')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(mobileAutomation).toBeVisible();
  await expect(mobileAutomation).toContainText('Reactive Mainnet');

  await page.getByTestId('mobile-network-mode-testnet').click();
  await expect(mobileMode).toHaveText('Testnet');
  await expect(mobileAutomation).toContainText('Reactive Lasna');

  expect(pageErrors).toEqual([]);
});
