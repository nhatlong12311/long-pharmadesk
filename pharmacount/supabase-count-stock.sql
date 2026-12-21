-- Apply after supabase-count-consistency.sql. NULL keeps blind counting.
-- [] enables catalogue stock; matched NXT totals include only quantity and item IDs.
-- The existing owner-only UPDATE policy and finalized-session trigger apply.
alter table public.inventory_sessions
  add column if not exists count_stock jsonb
  check (count_stock is null or jsonb_typeof(count_stock) = 'array');

grant update (count_stock) on public.inventory_sessions to authenticated;
