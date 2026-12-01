import { once } from 'node:events';
import { createServer } from 'node:http';

import { parseAbiItem } from 'viem';
import { expect, it } from 'vitest';

import { createChainClients } from '../src/chain/clients.js';
import { loadConfig } from '../src/config.js';

const env = { SUPABASE_URL: 'https://database.example', SUPABASE_SERVICE_ROLE_KEY: 'fixture-key' };

it('maps the retired Base indexer default to PublicNode and retains dedicated RPC settings', () => {
  const defaults = loadConfig({ ...env, BASE_MAINNET_RPC_URL: 'https://mainnet.base.org/' });
  expect(defaults.BASE_MAINNET_RPC_URL).toBe('https://base-rpc.publicnode.com');
  expect(defaults.BASE_MAINNET_RPC_FALLBACK_URL).toBe('https://base.gateway.tenderly.co');
  const dedicated = loadConfig({ ...env, BASE_MAINNET_RPC_URL: 'https://rpc.example/base' });
  expect(dedicated.BASE_MAINNET_RPC_URL).toBe('https://rpc.example/base');
});

it('tries the fallback once with the same Base log filter after an HTTP 429', async () => {
  const calls: Array<{ endpoint?: string; method: string; params: unknown[] }> = [];
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { id, method, params } = JSON.parse(body);
    calls.push({ endpoint: request.url, method, params });
    const primary = request.url === '/primary';
    response.writeHead(primary ? 429 : 200, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify({
        jsonrpc: '2.0',
        id,
        ...(primary
          ? { error: { code: -32011, message: 'request limit reached' } }
          : { result: [] }),
      }),
    );
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const bound = server.address();
    if (!bound || typeof bound === 'string') throw new Error('RPC test server did not bind to TCP');
    const url = `http://127.0.0.1:${bound.port}`;
    const { baseMainnet } = createChainClients(
      loadConfig({
        ...env,
        BASE_MAINNET_RPC_URL: `${url}/primary`,
        BASE_MAINNET_RPC_FALLBACK_URL: `${url}/fallback`,
      }),
    );
    const address = '0x1111111111111111111111111111111111111111';
    await expect(
      baseMainnet!.getLogs({
        address,
        event: parseAbiItem(
          'event Transfer(address indexed from, address indexed to, uint256 value)',
        ),
        fromBlock: 100n,
        toBlock: 1_099n,
      }),
    ).resolves.toEqual([]);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      endpoint: '/primary',
      method: 'eth_getLogs',
      params: [{ address, fromBlock: '0x64', toBlock: '0x44b' }],
    });
    expect(calls[1]).toEqual({ ...calls[0], endpoint: '/fallback' });
  } finally {
    server.close();
    await once(server, 'close');
  }
});
