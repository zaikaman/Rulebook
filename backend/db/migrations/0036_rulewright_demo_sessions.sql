-- Isolate Rulewright demo sessions from signed-in wallet quotas, cap each demo session at
-- 12 requests per UTC day, and provide an isolated 80 requests per UTC day guest bucket.

alter table rulewright_sessions
  add column demo boolean not null default false,
  add constraint rulewright_demo_session_testnet
    check (not demo or (network = 'testnet' and token_hash is not null and expires_at is not null));

alter table rulewright_jobs
  add column demo boolean not null default false;

update rulewright_sessions
  set demo = true
  where nonce like 'demo:%'
    and network = 'testnet'
    and token_hash is not null;

update rulewright_jobs j
  set demo = true
  from rulewright_sessions s
  where j.session_hash = s.token_hash
    and s.demo;

create index rulewright_jobs_quota_idx
  on rulewright_jobs (requested_at, owner, demo);

create index rulewright_jobs_demo_session_idx
  on rulewright_jobs (session_hash, requested_at) where demo;

create or replace function rulewright_enqueue(
  p_session text,
  p_origin text,
  p_payload jsonb,
  p_network text default 'testnet'
)
returns jsonb language plpgsql set search_path = public as $$
declare
  wallet text;
  is_demo boolean;
  job_id uuid;
  day_start timestamptz := date_trunc('day', now(), 'UTC');
begin
  if p_network not in ('testnet', 'mainnet') then
    return jsonb_build_object('status', 'unauthorized');
  end if;

  perform pg_advisory_xact_lock(16001);
  select owner, demo into wallet, is_demo from rulewright_sessions
    where token_hash = p_session
      and origin = p_origin
      and network = p_network
      and expires_at > now();
  if wallet is null then return jsonb_build_object('status', 'unauthorized'); end if;

  if (select count(*) from rulewright_jobs where requested_at >= day_start) >= 250
    or (not is_demo and (select count(*) from rulewright_jobs
          where requested_at >= day_start and owner = wallet and not demo) >= 20)
    or (is_demo and (
          (select count(*) from rulewright_jobs
            where requested_at >= day_start and owner = wallet and demo) >= 80
          or (select count(*) from rulewright_jobs
            where requested_at >= day_start and demo and session_hash = p_session) >= 12
        )) then
    return jsonb_build_object('status', 'limited');
  end if;
  if (select count(*) from rulewright_jobs where payload is not null and expires_at > now()) >= 6 then
    return jsonb_build_object('status', 'busy');
  end if;

  insert into rulewright_jobs (owner, session_hash, demo, payload)
    values (wallet, p_session, is_demo, p_payload)
    returning id into job_id;
  return jsonb_build_object('status', 'queued', 'id', job_id);
end;
$$;

do $$
declare
  target record;
  role_name text;
begin
  for target in
    select 'function' as kind, oid::regprocedure::text as name from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'rulewright_enqueue'
  loop
    execute format('revoke all on %s %s from public', target.kind, target.name);
    for role_name in select rolname from pg_roles where rolname in ('anon', 'authenticated') loop
      execute format('revoke all on %s %s from %I', target.kind, target.name, role_name);
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on %s %s to service_role', target.kind, target.name);
    end if;
  end loop;
end;
$$;
