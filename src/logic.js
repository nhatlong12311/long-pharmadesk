export const blank = () => ({opening:null,incoming:0,returned:0,outgoing:null,actual:null,machine:null,reserve:null,basis:'direct',note:''});
const rnd = n => Math.round(n * 1000) / 1000;
export function result(d) {
  const available = d.opening == null ? null : rnd(d.opening + (d.incoming ?? 0) + (d.returned ?? 0));
  const expected = available == null || d.outgoing == null ? null : rnd(available - d.outgoing);
  let target = d.machine ?? null;
  let invalid = false;
  if (d.basis === 'total') {
    invalid = target != null && d.reserve != null && d.reserve > target;
    target = target == null || d.reserve == null || invalid ? null : rnd(target - d.reserve);
  }
  // Older sales-based slips record a projected balance but no machine closing stock.
  if (d.basis === 'sales') target = null;
  const delta = d.actual == null || target == null ? null : rnd(d.actual - target);
  const status = delta == null ? 'wait' : delta === 0 ? 'ok' : 'diff';
  return {available,expected,target,delta,invalid,status};
}
export function priorDay(day) {
  const date = new Date(day + 'T12:00:00Z'); date.setUTCDate(date.getUTCDate()-1);
  return date.toISOString().slice(0,10);
}
export function validDay(day) {
  if(typeof day !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return false;
  const d = new Date(day + 'T12:00:00Z');
  return Number.isFinite(d.valueOf()) && d.toISOString().slice(0,10) === day;
}

export function shelfIssueResult(data, reference) {
  const inputs = [data.opening, data.actual, reference?.returns, data.dutyIssued];
  const measured = inputs.every(Number.isFinite)
    ? rnd(data.opening - data.actual + reference.returns + data.dutyIssued) : null;
  const target = reference?.issued ?? null;
  const delta = measured == null || target == null ? null : rnd(measured - target);
  return {issue:true, measured, target, delta, status:delta == null ? 'wait' : delta === 0 ? 'ok' : 'diff'};
}

export function comparison(row) {
  const {data,scope,reference,revision}=row;
  // Retain the original stock comparison on previously saved, stock-only slips.
  if(scope==='shelf' && (!revision || data.method==='shelfIssue' || reference?.returns!=null || reference?.issued!=null)) {
    return shelfIssueResult(data,reference);
  }
  return {...result(data), issue:false, measured:data.actual};
}
