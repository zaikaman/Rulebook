-- Keep canonical event state and its cursor in one transaction. Live bindings are
-- a projection of the Vault events; historical outcomes belong to the registered owner.
alter table workflow_v2_accounts add column created_block bigint;
alter table workflow_v2_activations add column source_block bigint;
alter table workflow_v2_market_listings add column unpublished_block bigint;
alter table workflow_v2_cursors add column legacy_block_number bigint;
update workflow_v2_cursors set legacy_block_number = block_number;

create table workflow_v2_agent_rebounds (
  deployment text not null,
  chain integer not null,
  vault text not null,
  block_number bigint not null,
  log_index integer not null,
  previous_agent text not null,
  next_agent text not null,
  primary key (deployment, chain, block_number, log_index)
);
alter table workflow_v2_agent_rebounds enable row level security;
revoke all on workflow_v2_agent_rebounds from anon, authenticated;
grant select, insert, delete on workflow_v2_agent_rebounds to service_role;

create function workflow_v2_apply_indexer_batch(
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

  insert into workflow_v2_cursors (deployment, chain, block_number, block_hash, block_time, updated_at)
    values (p_deployment, p_chain, p_block, p_hash, p_time, now())
  on conflict (deployment, chain) do update set block_number = excluded.block_number,
    block_hash = excluded.block_hash, block_time = excluded.block_time, updated_at = excluded.updated_at;
  return true;
end;
$$;

create function workflow_v2_rewind(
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
    legacy_block_number = case when replay_legacy then null else legacy_block end
    where deployment = p_deployment and chain = p_chain;

  if p_chain in (1597, 5318007) then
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

revoke execute on function workflow_v2_apply_indexer_batch(text, integer, bigint, text, bigint, text, timestamptz, jsonb)
  from public, anon, authenticated;
revoke execute on function workflow_v2_rewind(text, integer, bigint, text, bigint, bigint)
  from public, anon, authenticated;
grant execute on function workflow_v2_apply_indexer_batch(text, integer, bigint, text, bigint, text, timestamptz, jsonb)
  to service_role;
grant execute on function workflow_v2_rewind(text, integer, bigint, text, bigint, bigint)
  to service_role;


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
  end as status
from workflow_v2_runs r
join workflow_v2_accounts a on a.deployment = r.deployment
  and a.chain = case when r.chain in (130, 8453) then 1597 else 5318007 end
  and a.address = r.agent
join workflow_v2_activations w on w.deployment = r.deployment and w.chain = r.chain
  and w.agent = r.agent and w.workflow_id = r.workflow_id and w.epoch = r.epoch and w.program_hash = r.program_hash
left join lateral (
  select outcome.status, outcome.reason, outcome.transaction_hash, outcome.path
  from workflow_v2_outcomes outcome
  join workflow_v2_accounts v on v.deployment = outcome.deployment and v.chain = outcome.chain
    and v.address = outcome.vault and v.owner = a.owner
  where outcome.deployment = r.deployment and outcome.chain = r.chain and outcome.run_id = r.id
    and outcome.workflow_id = r.workflow_id and outcome.epoch = r.epoch
  order by outcome.block_number desc, outcome.log_index desc
  limit 1
) o on true;

create or replace view telegram_workflow_outcomes with (security_invoker = true) as
  select o.*, r.agent, w.title, r.program_hash, r.origin_chain, r.origin_transaction, r.origin_log_index
  from workflow_v2_outcomes o
  join workflow_v2_accounts v on v.deployment = o.deployment and v.chain = o.chain and v.address = o.vault
  join workflow_v2_runs r on r.deployment = o.deployment and r.chain = o.chain and r.id = o.run_id
    and r.workflow_id = o.workflow_id and r.epoch = o.epoch
  join workflow_v2_accounts a on a.deployment = r.deployment
    and a.chain = case when o.chain in (130, 8453) then 1597 else 5318007 end
    and a.address = r.agent and a.owner = v.owner
  join workflow_v2_activations w on w.deployment = r.deployment and w.chain = r.chain
    and w.agent = r.agent and w.workflow_id = r.workflow_id and w.epoch = r.epoch and w.program_hash = r.program_hash;

create or replace function telegram_process_workflow_notifications(
  p_deployment text, p_chain int, p_origin text, p_explorer text
)
returns void language sql set search_path = public as $$
  with candidates as materialized (
    select o.deployment, o.chain, o.transaction_hash, o.log_index, o.telegram_block_time,
      o.workflow_id, r.agent, r.id as run_id, w.title,
      case when o.chain in (130, 8453, 1597) then 1597 else 5318007 end as auto_chain
    from workflow_v2_outcomes o
    join workflow_v2_accounts v on v.deployment = o.deployment and v.chain = o.chain and v.address = o.vault
    join workflow_v2_runs r on r.deployment = o.deployment and r.chain = o.chain and r.id = o.run_id
      and r.workflow_id = o.workflow_id and r.epoch = o.epoch
    join workflow_v2_accounts a on a.deployment = r.deployment
      and a.chain = case when o.chain in (130, 8453) then 1597 else 5318007 end
      and a.address = r.agent and a.owner = v.owner
    join workflow_v2_activations w on w.deployment = r.deployment and w.chain = r.chain
      and w.agent = r.agent and w.workflow_id = r.workflow_id and w.epoch = r.epoch and w.program_hash = r.program_hash
    where o.deployment = p_deployment and o.chain = p_chain and o.status = 1
      and o.telegram_processed_at is null and o.telegram_block_time > now() - interval '1 day'
    order by o.telegram_block_time, o.block_number, o.log_index
    limit 25 for update of o skip locked
  ), expired as (
    select deployment, chain, transaction_hash, log_index from workflow_v2_outcomes
    where deployment = p_deployment and chain = p_chain and status = 1
      and telegram_processed_at is null and telegram_block_time <= now() - interval '1 day'
    order by telegram_block_time limit 25 for update skip locked
  ), cleared as (
    update workflow_v2_outcomes o set telegram_processed_at = now() from expired e
    where (o.deployment, o.chain, o.transaction_hash, o.log_index)
      = (e.deployment, e.chain, e.transaction_hash, e.log_index)
  ), handled as (
    update workflow_v2_outcomes o set telegram_processed_at = now() from candidates c
    where (o.deployment, o.chain, o.transaction_hash, o.log_index)
      = (c.deployment, c.chain, c.transaction_hash, c.log_index)
    returning o.deployment, o.chain, o.transaction_hash, o.log_index
  )
  insert into telegram_deliveries (
    automation_chain, agent, connection_id, chain_id, tx_hash, log_index, workflow_id, block_time, message
  )
  select c.auto_chain, c.agent, a.connection_id, c.chain, c.transaction_hash, c.log_index, c.workflow_id,
    c.telegram_block_time, concat_ws(E'\n',
      'Rulebook · Workflow confirmed', c.title,
      p_origin || '/runs/' || c.run_id || case when c.auto_chain = 1597 then '?network=mainnet' else '' end,
      p_explorer || '/tx/' || c.transaction_hash)
  from candidates c join handled h using (deployment, chain, transaction_hash, log_index)
  cross join lateral telegram_workflow_destination(c.agent, c.workflow_id, c.telegram_block_time, c.auto_chain) a
  on conflict (chain_id, tx_hash, log_index) do nothing;
$$;
