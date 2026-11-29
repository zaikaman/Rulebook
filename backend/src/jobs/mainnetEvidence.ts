import { spawn } from 'node:child_process';
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';

export function registerMainnetEvidence(app: FastifyInstance): void {
  const token = process.env.MAINNET_EVIDENCE_TRIGGER_TOKEN;
  const job = process.env.MAINNET_EVIDENCE_JOB_ID;
  const databaseUrl = process.env.DATABASE_URL ?? process.env.SUPABASE_DB_URL;
  if (!token || !job || !databaseUrl) return;

  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const digest = (value: string) => createHash('sha256').update(value).digest();
  const expected = digest(`Bearer ${token}`);
  const authorized = (value: string | undefined) =>
    typeof value === 'string' && timingSafeEqual(digest(value), expected);
  const path = '/internal/mainnet-evidence';
  const worker = fileURLToPath(new URL('../../scripts/mainnet-evidence.mjs', import.meta.url));
  let active = false;

  app.addHook('onClose', async () => pool.end());

  app.get(path, async (request, reply) => {
    if (!authorized(request.headers.authorization)) return reply.code(404).send();
    const result = await pool.query(
      'select state, next_day, journal, updated_at from public.mainnet_evidence_batches where id = $1',
      [job],
    );
    if (!result.rows[0]) return reply.code(404).send();
    return reply.header('Cache-Control', 'no-store').send(result.rows[0]);
  });

  app.post(path, async (request, reply) => {
    if (!authorized(request.headers.authorization)) return reply.code(404).send();
    if (active) return reply.code(202).send({ accepted: true });
    const result = await pool.query(
      `select state from public.mainnet_evidence_batches
       where id = $1 and state = 'ready' and next_day = (now() at time zone 'utc')::date`,
      [job],
    );
    if (!result.rowCount) return reply.send({ accepted: false });
    if (active) return reply.code(202).send({ accepted: true });

    const script = spawn(process.execPath, [worker], { stdio: ['ignore', 'ignore', 'ignore'] });
    active = true;
    script.once('error', () => {
      active = false;
      app.log.error('Could not start mainnet evidence worker');
    });
    script.once('exit', (code, signal) => {
      active = false;
      if (code !== 0) app.log.error({ code, signal }, 'Mainnet evidence worker stopped');
    });
    return reply.code(202).send({ accepted: true });
  });
}
