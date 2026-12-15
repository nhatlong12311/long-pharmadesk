create or replace function public.pc_list_inventory_runs()
returns table(id uuid, name text, created_at timestamptz, closed_at timestamptz, total bigint, counted bigint)
language sql stable security invoker set search_path = ''
as $$
 select s.id, s.name::text, s.created_at, s.closed_at,
   (select count(*) from public.inventory_items i where i.session_id = s.id),
   (select count(distinct c.item_id) from public.inventory_counts c where c.session_id = s.id)
 from public.inventory_sessions s
 where auth.uid() is not null and coalesce(auth.jwt()->>'is_anonymous','false') <> 'true'
 order by (s.closed_at is null) desc, s.created_at desc, s.id
$$;
revoke all on function public.pc_list_inventory_runs() from public, anon;
grant execute on function public.pc_list_inventory_runs() to authenticated;
