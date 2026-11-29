import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerMainnetEvidence } from '../src/jobs/mainnetEvidence.js';

const { query, spawn } = vi.hoisted(() => ({ query: vi.fn(), spawn: vi.fn() }));
vi.mock('pg', () => ({
  Pool: class {
    query = query;
    end = async () => undefined;
  },
}));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn,
}));

const url = '/internal/mainnet-evidence';
const token = 'test-trigger-token';
const headers = { authorization: `Bearer ${token}` };

function application() {
  vi.stubEnv('MAINNET_EVIDENCE_TRIGGER_TOKEN', token);
  vi.stubEnv('MAINNET_EVIDENCE_JOB_ID', 'test-job');
  vi.stubEnv('DATABASE_URL', 'postgres://localhost/proof');
  const app = Fastify();
  registerMainnetEvidence(app);
  return app;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe('mainnet evidence trigger', () => {
  it('requires authentication before it can access batch state or spawn a worker', async () => {
    const app = application();
    try {
      expect((await app.inject({ url })).statusCode).toBe(404);
      expect(
        (await app.inject({ url, method: 'POST', headers: { authorization: 'Bearer wrong' } }))
          .statusCode,
      ).toBe(404);
      expect(query).not.toHaveBeenCalled();
      expect(spawn).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('never spawns a worker if there is no ready batch for the current date', async () => {
    const app = application();
    query.mockResolvedValue({ rowCount: 0, rows: [] });
    try {
      const response = await app.inject({ url, method: 'POST', headers });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ accepted: false });
      expect(spawn).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('returns private evidence status without signing or triggering a run', async () => {
    const app = application();
    query.mockResolvedValue({ rowCount: 1, rows: [{ state: 'complete' }] });
    try {
      const response = await app.inject({ url, headers });
      expect(response.json()).toEqual({ state: 'complete' });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(spawn).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });
});
