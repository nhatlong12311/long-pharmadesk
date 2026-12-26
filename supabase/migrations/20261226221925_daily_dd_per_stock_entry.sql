-- TT only. Preserve the raw imported amount and attach surplus to a count revision.
set local lock_timeout='4s';
alter table tt_inventory.stock_entries add column dd_qty numeric
  check (dd_qty between 0 and 999999999 and dd_qty=round(dd_qty,3));
do $patch$
declare
 src text:=pg_get_functiondef('tt_inventory.tt_stock(text,text,jsonb)'::regprocedure);
 old_insert text:='insert into stock_entries(drug,day,warehouse,shelf,moved,request_id,adjustment) values(drug_id,dt,wh-transfer,counted,greatest(0,transfer),rid,adjustment_value);';
 old_ending text:='case when not f.report_stale then f.ending end as ending,';
begin
 if strpos(src,old_insert)=0 or strpos(src,old_ending)=0 or strpos(src,'adjustment_value numeric;')=0 then
   raise exception 'Review tt_stock version before installing DD';
 end if;
 src:=replace(src,'adjustment_value numeric;', 'adjustment_value numeric; surplus numeric;');
 src:=replace(src,old_ending,$read$
        case when not f.report_stale then f.ending end as machine_raw,
        case when s.day=dt then s.dd_qty end as dd_qty,
        case when not f.report_stale then f.ending + coalesce(case when s.day=dt then s.dd_qty end,0) end as ending,$read$);
 src:=replace(src,old_insert,$save$
  if exists (select from effective_stock_notes(dt) n where n.drug=drug_id and n.note ~* '(^|[^[:alnum:]])(dd|đđ|dược[[:space:]]+dư)([^[:alpha:]]|$)') then
    if jsonb_typeof(payload->'dd_qty') is distinct from 'number' then
      raise exception 'Vui lòng mở lại sổ và nhập Dược dư, nhập 0 nếu không có.';
    end if;
    perform check_numbers(jsonb_build_object('dd_qty',payload->'dd_qty'),array['dd_qty']);
    surplus:=(payload->>'dd_qty')::numeric;
  elsif payload ? 'dd_qty' then
    raise exception 'Ghi chú DD đã thay đổi. Vui lòng mở lại thuốc.';
  end if;
  insert into stock_entries(drug,day,warehouse,shelf,moved,request_id,adjustment,dd_qty)
    values(drug_id,dt,wh-transfer,counted,greatest(0,transfer),rid,adjustment_value,surplus);$save$);
 execute src;
end $patch$;
