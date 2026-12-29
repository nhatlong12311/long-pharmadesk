-- Run after supabase-per-person-counts.sql and supabase-count-consistency.sql.
-- Keep four-argument clients, count receipts, history and table permissions intact.
-- Use the same transaction snapshot for contributions and their aggregate.
begin;
create or replace function pharmacount_private.pc_team_snapshot(
  p_session uuid, p_offset integer, p_limit integer, p_item text
)
returns table (
  id bigint,item_id text,count_values jsonb,note text,actual numeric,
  created_at timestamptz,users_email text,own_version text,own_values jsonb,own_note text,
  people jsonb
)
language plpgsql stable security definer set search_path = ''
as $$
declare guest boolean := pharmacount_private.pc_is_guest();
begin
  if auth.uid() is null or pharmacount_private.pc_can_view(p_session) is not true then
    raise exception 'Inventory access denied' using errcode='42501';
  end if;
  return query
    with labels as materialized (
      -- Keep account aliases consistent across both positions, without disclosing addresses.
      select c.user_id,row_number() over(order by min(c.id)) as ordinal
      from public.inventory_counts c
      where c.session_id=p_session and (c.counter_name is null or strpos(c.counter_name,'@')>0)
      group by c.user_id
    )
    select s.id,s.item_id,s.count_values,case when guest then '' else s.note end,s.actual,s.created_at,
           case when guest and strpos(s.users_email,'@')>0 then 'Thành viên' else s.users_email end,
           s.own_version,s.own_values,s.own_note,team.people
    from pharmacount_private.pc_inventory_count_snapshot(p_session,p_offset,p_limit,p_item) s
    cross join lateral (
      select jsonb_agg(jsonb_build_object('name',person.label,'amount',person.actual)
                       order by person.id) as people
      from (
        select distinct on (c.counter_key) c.id,c.actual,
          case when nullif(btrim(c.counter_name),'') is not null and strpos(c.counter_name,'@')=0
                 then btrim(c.counter_name)
               when c.user_id=inv.owner_id then 'Chủ đợt'
               else 'Thành viên ' || coalesce(l.ordinal::text,'')
          end as label
        from public.inventory_counts c
        join public.inventory_sessions inv on inv.id=c.session_id
        left join labels l on l.user_id=c.user_id
        where c.session_id=p_session and c.item_id=s.item_id
        order by c.counter_key,c.id desc
      ) person
    ) team
    order by s.item_id;
end;
$$;

-- A required extra key keeps the old PostgREST request unambiguous.
create or replace function public.pc_inventory_count_snapshot(
  p_session uuid,p_offset integer,p_limit integer,p_item text,p_with_people boolean
)
returns table (
  id bigint,item_id text,count_values jsonb,note text,actual numeric,
  created_at timestamptz,users_email text,own_version text,own_values jsonb,own_note text,
  people jsonb
)
language sql stable security invoker set search_path = ''
as $$
  select * from pharmacount_private.pc_team_snapshot(p_session,p_offset,p_limit,p_item)
  where p_with_people is true order by item_id;
$$;
revoke all on function pharmacount_private.pc_team_snapshot(uuid,integer,integer,text),
  public.pc_inventory_count_snapshot(uuid,integer,integer,text,boolean) from public,anon;
grant execute on function pharmacount_private.pc_team_snapshot(uuid,integer,integer,text),
  public.pc_inventory_count_snapshot(uuid,integer,integer,text,boolean) to authenticated;
commit;
