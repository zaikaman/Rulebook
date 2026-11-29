create table public.mainnet_evidence_batches (
  id text primary key,
  state text not null check (state in ('ready', 'running', 'stopped', 'complete')),
  next_day date,
  journal jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.mainnet_evidence_batches enable row level security;
revoke all on public.mainnet_evidence_batches from public;

do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated', 'service_role'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on public.mainnet_evidence_batches from %I', api_role);
    end if;
  end loop;
end;
$$;
