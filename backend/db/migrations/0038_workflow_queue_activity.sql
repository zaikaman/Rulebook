-- Queue events have no origin transaction or settlement chain in their deployed ABI.
create table workflow_v2_queue_events (
  deployment text not null,
  chain integer not null check (chain in (1597, 5318007)),
  agent text not null,
  workflow_id text not null,
  run_id text not null,
  kind text not null check (kind in ('queued', 'dropped')),
  transaction_hash text not null,
  block_number bigint not null,
  log_index integer not null,
  primary key (deployment, chain, block_number, log_index)
);
create index workflow_v2_queue_events_agent_order
  on workflow_v2_queue_events (deployment, chain, agent, block_number desc, log_index desc);
create index workflow_v2_runs_queue_match on workflow_v2_runs (deployment, id);

alter table workflow_v2_queue_events enable row level security;
revoke all on workflow_v2_queue_events from anon, authenticated;
grant select, insert, delete on workflow_v2_queue_events to service_role;

alter table workflow_v2_cursors add column queue_history_target bigint;
alter table workflow_v2_cursors add column queue_history_block bigint;
update workflow_v2_cursors set queue_history_target = block_number where chain in (1597, 5318007);

create function workflow_v2_apply_queue_history_batch(
  p_deployment text, p_chain integer, p_canonical_block bigint, p_canonical_hash text,
  p_expected_block bigint, p_block bigint, p_events jsonb
) returns boolean language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_deployment || ':' || p_chain::text, 9037));
  update workflow_v2_cursors set queue_history_block = p_block
    where deployment = p_deployment and chain = p_chain
      and block_number = p_canonical_block and block_hash = p_canonical_hash
      and queue_history_block is not distinct from p_expected_block
      and p_block > coalesce(p_expected_block, -1)
      and p_block <= least(block_number, queue_history_target) and queue_history_target is not null;
  if not found then return false; end if;

  insert into workflow_v2_queue_events
    (deployment, chain, agent, workflow_id, run_id, kind, transaction_hash, block_number, log_index)
    select p_deployment, p_chain, e.agent, e.workflow_id, e.run_id, e.kind,
      e.transaction_hash, e.block_number, e.log_index
    from jsonb_populate_recordset(null::workflow_v2_queue_events, p_events) e
    where e.block_number > coalesce(p_expected_block, -1) and e.block_number <= p_block
  on conflict do nothing;
  return true;
end;
$$;

revoke execute on function workflow_v2_apply_queue_history_batch(text, integer, bigint, text, bigint, bigint, jsonb)
  from public, anon, authenticated;
grant execute on function workflow_v2_apply_queue_history_batch(text, integer, bigint, text, bigint, bigint, jsonb)
  to service_role;

create or replace function workflow_v2_apply_indexer_batch(
  p_deployment text, p_chain integer, p_expected_block bigint, p_expected_hash text,
  p_block bigint, p_hash text, p_time timestamptz, p_events jsonb
) returns boolean language plpgsql set search_path = public as $$
declare
  current_block bigint;
  current_hash text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_deployment || ':' || p_chain::text, 9037));
  select block_number, block_hash into current_block, current_hash
    from workflow_v2_cursors where deployment = p_deployment and chain = p_chain;
  if (current_block, current_hash) is distinct from (p_expected_block, p_expected_hash)
      or (current_block is not null and current_block >= p_block) then return false; end if;

  insert into workflow_v2_accounts (deployment, chain, address, owner, agent, created_block)
    select p_deployment, p_chain, e.address, e.owner, e.agent, e.created_block
    from jsonb_populate_recordset(null::workflow_v2_accounts, p_events->'accounts') e
  on conflict (deployment, chain, owner) do update set
    address = excluded.address,
    agent = case when workflow_v2_accounts.address = excluded.address
      then workflow_v2_accounts.agent else excluded.agent end,
    created_block = excluded.created_block;

  insert into workflow_v2_market_listings
    (deployment, chain, id, owner, agent, workflow_id, program_hash, program, title,
      description, visible, block_number, log_index, origin_chain, trigger)
    select p_deployment, e.chain, e.id, e.owner, e.agent, e.workflow_id, e.program_hash,
      e.program, e.title, e.description, true, e.block_number, e.log_index, e.origin_chain, e.trigger
    from jsonb_populate_recordset(null::workflow_v2_market_listings, p_events->'listings') e
  on conflict (deployment, id) do update set
    chain = excluded.chain, owner = excluded.owner, agent = excluded.agent,
    workflow_id = excluded.workflow_id, program_hash = excluded.program_hash, program = excluded.program,
    title = excluded.title, description = excluded.description, visible = true,
    block_number = excluded.block_number, log_index = excluded.log_index,
    origin_chain = excluded.origin_chain, trigger = excluded.trigger, unpublished_block = null;

  update workflow_v2_market_listings l set visible = false, unpublished_block = e.block_number
    from jsonb_to_recordset(p_events->'unpublished') e(id text, block_number bigint)
    where l.deployment = p_deployment and l.id = e.id;

  with recorded as (
    insert into workflow_v2_agent_rebounds
      (deployment, chain, vault, block_number, log_index, previous_agent, next_agent)
      select p_deployment, p_chain, e.vault, e.block_number, e.log_index, e.previous_agent, e.next_agent
      from jsonb_populate_recordset(null::workflow_v2_agent_rebounds, p_events->'rebinds') e
    on conflict do nothing
    returning vault, next_agent, block_number, log_index
  ), latest as (
    select distinct on (vault) vault, next_agent from recorded
      order by vault, block_number desc, log_index desc
  )
  update workflow_v2_accounts a set agent = latest.next_agent from latest
    where a.deployment = p_deployment and a.chain = p_chain and a.address = latest.vault;

  insert into workflow_v2_activations
    (deployment, chain, agent, workflow_id, epoch, program_hash, title, source_block)
    select p_deployment, e.chain, e.agent, e.workflow_id, e.epoch, e.program_hash, e.title, e.source_block
    from jsonb_populate_recordset(null::workflow_v2_activations, p_events->'activations') e
  on conflict (deployment, chain, agent, workflow_id, epoch) do update set
    program_hash = excluded.program_hash, title = excluded.title, source_block = excluded.source_block;

  insert into workflow_v2_runs
    (deployment, chain, id, agent, workflow_id, program_hash, epoch, origin_chain,
      origin_transaction, origin_log_index, lasna_transaction, lasna_block, expires_at)
    select p_deployment, e.chain, e.id, e.agent, e.workflow_id, e.program_hash, e.epoch,
      e.origin_chain, e.origin_transaction, e.origin_log_index, e.lasna_transaction, e.lasna_block, e.expires_at
    from jsonb_populate_recordset(null::workflow_v2_runs, p_events->'runs') e
  on conflict (deployment, chain, id) do update set
    agent = excluded.agent, workflow_id = excluded.workflow_id, program_hash = excluded.program_hash,
    epoch = excluded.epoch, origin_chain = excluded.origin_chain, origin_transaction = excluded.origin_transaction,
    origin_log_index = excluded.origin_log_index, lasna_transaction = excluded.lasna_transaction,
    lasna_block = excluded.lasna_block, expires_at = excluded.expires_at;

  insert into workflow_v2_outcomes
    (deployment, chain, run_id, workflow_id, vault, epoch, transaction_hash, block_number,
      log_index, status, reason, path, telegram_block_time)
    select p_deployment, p_chain, e.run_id, e.workflow_id, e.vault, e.epoch, e.transaction_hash,
      e.block_number, e.log_index, e.status, e.reason, e.path, e.telegram_block_time
    from jsonb_populate_recordset(null::workflow_v2_outcomes, p_events->'outcomes') e
  on conflict (deployment, chain, transaction_hash, log_index) do update set
    run_id = excluded.run_id, workflow_id = excluded.workflow_id, vault = excluded.vault,
    epoch = excluded.epoch, block_number = excluded.block_number, status = excluded.status,
    reason = excluded.reason, path = excluded.path,
    telegram_block_time = coalesce(excluded.telegram_block_time, workflow_v2_outcomes.telegram_block_time);

  insert into workflow_v2_queue_events
    (deployment, chain, agent, workflow_id, run_id, kind, transaction_hash, block_number, log_index)
    select p_deployment, p_chain, e.agent, e.workflow_id, e.run_id, e.kind,
      e.transaction_hash, e.block_number, e.log_index
    from jsonb_populate_recordset(null::workflow_v2_queue_events, p_events->'queue_events') e
  on conflict do nothing;

  -- An older worker can keep indexing during a rolling release. Cover its new blocks as history.
  insert into workflow_v2_cursors (deployment, chain, block_number, block_hash, block_time, updated_at, queue_history_target)
    values (p_deployment, p_chain, p_block, p_hash, p_time, now(),
      case when p_chain in (1597, 5318007) and not (p_events ? 'queue_events') then p_block end)
  on conflict (deployment, chain) do update set block_number = excluded.block_number,
    block_hash = excluded.block_hash, block_time = excluded.block_time, updated_at = excluded.updated_at,
    queue_history_target = greatest(workflow_v2_cursors.queue_history_target, excluded.queue_history_target);
  return true;
end;
$$;

create or replace function workflow_v2_rewind(
  p_deployment text, p_chain integer, p_expected_block bigint, p_expected_hash text,
  p_block bigint, p_floor bigint
) returns boolean language plpgsql set search_path = public as $$
declare
  legacy_block bigint;
  rewind_block bigint := p_block;
  replay_legacy boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_deployment || ':' || p_chain::text, 9037));
  select legacy_block_number into legacy_block from workflow_v2_cursors
    where deployment = p_deployment and chain = p_chain and block_number = p_expected_block
      and block_hash = p_expected_hash and p_floor <= p_block and p_block < p_expected_block;
  if not found then return false; end if;
  -- Pre-upgrade writes did not record the blocks that created accounts or changed bindings.
  -- If the rewind crosses that cursor, rebuild this chain's projection from its factory.
  replay_legacy := coalesce(p_block < legacy_block, false);
  if replay_legacy then rewind_block := p_floor; end if;
  update workflow_v2_cursors set block_number = rewind_block, block_hash = null,
    block_time = null, updated_at = now(),
    queue_history_block = case when queue_history_block > rewind_block then rewind_block else queue_history_block end,
    legacy_block_number = case when replay_legacy then null else legacy_block end
    where deployment = p_deployment and chain = p_chain;

  if p_chain in (1597, 5318007) then
    delete from workflow_v2_queue_events
      where deployment = p_deployment and chain = p_chain and block_number > rewind_block;
    delete from workflow_v2_runs where deployment = p_deployment and lasna_block > rewind_block;
    delete from workflow_v2_activations where deployment = p_deployment
      and (replay_legacy or source_block > rewind_block);
    delete from workflow_v2_market_listings where deployment = p_deployment and block_number > rewind_block;
    update workflow_v2_market_listings set visible = true, unpublished_block = null
      where deployment = p_deployment and unpublished_block > rewind_block;
  else
    delete from workflow_v2_outcomes where deployment = p_deployment and chain = p_chain and block_number > rewind_block;
    with first_reverted as (
      select distinct on (vault) vault, previous_agent from workflow_v2_agent_rebounds
      where deployment = p_deployment and chain = p_chain and block_number > rewind_block
      order by vault, block_number, log_index
    )
    update workflow_v2_accounts a set agent = r.previous_agent from first_reverted r
      where a.deployment = p_deployment and a.chain = p_chain and a.address = r.vault;
    delete from workflow_v2_agent_rebounds
      where deployment = p_deployment and chain = p_chain and block_number > rewind_block;
  end if;
  delete from workflow_v2_accounts
    where deployment = p_deployment and chain = p_chain
      and (replay_legacy or created_block > rewind_block);
  return true;
end;
$$;

create view workflow_v2_queue_activity with (security_invoker = true) as
select q.*, a.owner, activation.title, coalesce(matching.chain, activation.chain) as settlement_chain,
  matching.origin_chain, matching.origin_transaction
from workflow_v2_queue_events q
join workflow_v2_accounts a
  on a.deployment = q.deployment and a.chain = q.chain and a.address = q.agent
left join lateral (
  select r.chain, r.origin_chain, nullif(r.origin_transaction, '0x' || repeat('0', 64)) as origin_transaction
  from workflow_v2_runs r
  where r.deployment = q.deployment and r.agent = q.agent
    and r.workflow_id = q.workflow_id and r.id = q.run_id
  order by r.lasna_block desc, r.chain
  limit 1
) matching on true
left join lateral (
  select w.title, w.chain from workflow_v2_activations w
  where w.deployment = q.deployment and w.agent = q.agent and w.workflow_id = q.workflow_id
    and w.source_block <= q.block_number
  order by w.source_block desc, w.epoch desc, w.chain
  limit 1
) activation on true;

revoke all on workflow_v2_queue_activity from anon, authenticated;
grant select on workflow_v2_queue_activity to service_role;

create or replace view workflow_v2_activity with (security_invoker = true) as
select
  r.deployment,
  r.chain,
  r.id,
  r.agent,
  r.workflow_id,
  r.program_hash,
  r.epoch,
  r.origin_chain,
  r.origin_transaction,
  r.origin_log_index,
  r.lasna_transaction,
  r.lasna_block,
  r.expires_at,
  a.owner, w.title, o.transaction_hash as destination_transaction, o.path,
  nullif(o.reason, '0x00000000') as reason,
  case
    when o.status = 1 then 'confirmed'
    when o.status = 2 then 'skipped'
    when o.status = 3 then 'expired'
    when o.status = 4 then 'failed'
    when o.status = 6 then 'in grace period'
    when r.expires_at <= extract(epoch from statement_timestamp()) then 'expired'
    else 'pending'
  end as status, o.vault
from workflow_v2_runs r
join workflow_v2_accounts a on a.deployment = r.deployment
  and a.chain = case when r.chain in (130, 8453) then 1597 else 5318007 end
  and a.address = r.agent
join workflow_v2_activations w on w.deployment = r.deployment and w.chain = r.chain
  and w.agent = r.agent and w.workflow_id = r.workflow_id and w.epoch = r.epoch and w.program_hash = r.program_hash
left join lateral (
  select outcome.vault, outcome.status, outcome.reason, outcome.transaction_hash, outcome.path
  from workflow_v2_outcomes outcome
  join workflow_v2_accounts v on v.deployment = outcome.deployment and v.chain = outcome.chain
    and v.address = outcome.vault and v.owner = a.owner
  where outcome.deployment = r.deployment and outcome.chain = r.chain and outcome.run_id = r.id
    and outcome.workflow_id = r.workflow_id and outcome.epoch = r.epoch
  order by outcome.block_number desc, outcome.log_index desc
  limit 1
) o on true;
